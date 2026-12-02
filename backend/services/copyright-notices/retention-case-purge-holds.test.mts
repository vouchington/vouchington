import {
  raceCopyrightPurgeWithCorrespondence,
  readCopyrightPurgeAssessmentPointers,
} from '@voucha/test-helpers/copyright-purge-writer-race'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { releaseOpenPreservationHoldsForTest } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import type { CopyrightCasePurgeJobData } from '../../queues/psql/types.mts'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  addCopyrightCasePurgeFixtureParty,
  eraseCopyrightCasePurgeFixtureEvidence,
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  settleCopyrightCasePurgeFixtureActions,
  useCopyrightCasePurgePageSize,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { releaseOpenPreservationHoldsForTest } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { placeUserPreservationHold } from '../users/preservation-holds.mts'
import { runCopyrightAccountClockSyncPage } from './retention-account-clock-sync.mts'
import { placeCopyrightCasePreservationHold } from './retention-review-closures.mts'
import { runIsolatedCopyrightCasePurgePage } from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-isolation'

// PostgreSQL fixtures use clock_timestamp(), so only the service's injected clock moves forward.
const PURGE_NOW = new Date('2100-01-01T12:00:00.000Z')

function firstPage(noticeId: string): CopyrightCasePurgeJobData {
  return {
    noticeId,
    phase: 'parties',
    phaseIndex: 0,
    afterId: null,
    legalClockAt: null,
    proofVersion: null,
  }
}

describe('copyright case purge holds placed mid-purge', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()
  const setPageSize = useCopyrightCasePurgePageSize()

  // no-mistakes-timeout-reason: reviewed email fixture and bounded PostgreSQL purge pages
  it('defers while a party account hold waits for its clock sync, then stops on the hold', async () => {
    await setPageSize(1)
    const [admin, entry] = await Promise.all([
      createTestUser({ administrator: true }),
      createRetentionEmailCase(),
    ])
    await addCopyrightCasePurgeFixtureParty(entry.noticeId, entry.posterId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    const first = await runIsolatedCopyrightCasePurgePage(firstPage(entry.noticeId), PURGE_NOW)
    expect(first.hasMore).toBe(true)

    onTestFinished(() => releaseOpenPreservationHoldsForTest([entry.posterId], admin.id))
    await placeUserPreservationHold(admin, entry.posterId, 'party-hold-during-purge')
    onTestFinished(() => releaseOpenPreservationHoldsForTest([entry.posterId], admin.id))
    const deferred = await runIsolatedCopyrightCasePurgePage(first.data, PURGE_NOW)
    expect(deferred).toMatchObject({ hasMore: true, deferred: true })
    expect(deferred.data).toEqual(first.data)

    let sync = await runCopyrightAccountClockSyncPage({
      accountUserId: entry.posterId,
      afterNoticeId: null,
      sourceVersion: null,
    })
    for (let step = 0; step < 20 && sync.hasMore; step += 1)
      sync = await runCopyrightAccountClockSyncPage(sync.data)
    expect(sync.hasMore).toBe(false)
    let data = deferred.data
    let page = await runIsolatedCopyrightCasePurgePage(data, PURGE_NOW)
    for (let step = 0; step < 200 && page.hasMore; step += 1) {
      data = page.data
      page = await runIsolatedCopyrightCasePurgePage(data, PURGE_NOW)
    }
    expect(page.hasMore).toBe(false)
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toMatchObject({ live: true })
  }, 30_000)

  // no-mistakes-timeout-reason: reviewed email fixture, emulator evidence bucket, and bounded pages
  it('stops a purge whose case hold lands after evidence erasure started', async () => {
    await setPageSize(1)
    const entry = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    for (const key of entry.evidenceKeys) await bucket.put(key, { versions: 3, deleteMarker: true })
    let data = firstPage(entry.noticeId)
    for (let step = 0; step < 1_000 && data.phase !== 'evidence'; step += 1) {
      const page = await runIsolatedCopyrightCasePurgePage(data, PURGE_NOW)
      expect(page.hasMore).toBe(true)
      data = page.data
    }
    expect(data.phase).toBe('evidence')
    const started = await runIsolatedCopyrightCasePurgePage(data, PURGE_NOW)
    expect(started.hasMore).toBe(true)
    const versionsBeforeHold = await Promise.all(entry.evidenceKeys.map(bucket.countVersions))
    // The started page erased part of the evidence; the rest must survive the hold.
    expect(versionsBeforeHold.reduce((total, count) => total + count)).toBeGreaterThan(0)

    await placeCopyrightCasePreservationHold(entry.moderator, entry.noticeId, 'litigation_threat')
    const stopped = await runIsolatedCopyrightCasePurgePage(started.data, PURGE_NOW)
    expect(stopped.hasMore).toBe(false)
    expect(await Promise.all(entry.evidenceKeys.map(bucket.countVersions))).toEqual(
      versionsBeforeHold,
    )
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toMatchObject({ live: true })
  }, 30_000)

  // no-mistakes-timeout-reason: reviewed email fixture, bounded proof pages, and a real correspondence race
  it('commits concurrent case correspondence and cuts the pointer only when the purge page commits', async () => {
    const pageSize = 100
    await setPageSize(pageSize)
    const entry = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    await eraseCopyrightCasePurgeFixtureEvidence(entry.noticeId, pageSize)
    let data = firstPage(entry.noticeId)
    for (
      let step = 0;
      step < 1_000 && !(data.phase === 'pointers' && data.phaseIndex === 1);
      step += 1
    ) {
      const page = await runIsolatedCopyrightCasePurgePage(data, PURGE_NOW)
      expect(page.hasMore).toBe(true)
      data = page.data
    }
    expect(data).toMatchObject({ phase: 'pointers', phaseIndex: 1 })
    const { pageOutcome, message } = await raceCopyrightPurgeWithCorrespondence(
      entry.noticeId,
      () => runIsolatedCopyrightCasePurgePage(data, PURGE_NOW),
    )
    const [pointers, aggregate] = await Promise.all([
      readCopyrightPurgeAssessmentPointers(entry.noticeId),
      getCopyrightNoticePrivateAggregate(entry.noticeId),
    ])
    expect({ pageOutcome, pointers }).toEqual(
      expect.toBeOneOf([
        {
          pageOutcome: {
            status: 'fulfilled',
            value: expect.objectContaining({
              hasMore: true,
              data: expect.objectContaining({ phase: 'pointers', phaseIndex: 2 }),
            }),
          },
          pointers: { total: 1, remaining: 0 },
        },
        {
          pageOutcome: {
            status: 'rejected',
            reason: expect.objectContaining({
              status: 409,
              cause: expect.objectContaining({ code: '40001' }),
            }),
          },
          pointers: { total: 1, remaining: 1 },
        },
      ]),
    )
    expect(aggregate?.notice.id).toBe(entry.noticeId)
    expect(aggregate?.correspondence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: message.id, body_ciphertext: message.body_ciphertext }),
      ]),
    )
  }, 30_000)
})
