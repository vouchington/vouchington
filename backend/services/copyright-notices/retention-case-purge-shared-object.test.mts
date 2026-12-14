import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { linkCopyrightEmailIntakeToNotice } from '@voucha/test-helpers/copyright-email-intake-link'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  addRetentionArtifact,
  createRetentionMinimalCase,
} from '@voucha/test-helpers/services/copyright-notices/retention-minimal-case'
import { createRetentionParsedEmail } from '@voucha/test-helpers/services/copyright-notices/retention-parsed-email'
import { getCopyrightNoticePrivateAggregate } from '@voucha/test-helpers/services/copyright-notices/private-aggregate'
import {
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  readCopyrightCasePurgeFixtureObject,
  settleCopyrightCasePurgeFixtureActions,
  useCopyrightCasePurgePageSize,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { rejectCopyrightEmailCorrespondence } from './email-correspondence-rejection.mts'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'

const PURGE_NOW = new Date('2100-01-01T12:00:00.000Z')

async function assertSharedObjectDeleted(key: string, count: number): Promise<void> {
  expect(count).toBe(0)
  expect(await readCopyrightCasePurgeFixtureObject(key)).toBeNull()
}

async function assertKeyReused(key: string): Promise<void> {
  const freshCase = await createRetentionMinimalCase()
  await addRetentionArtifact(freshCase.submissionId, key)
  expect(await readCopyrightCasePurgeFixtureObject(key)).toMatchObject({ claimed: false })
}

describe('copyright case purge shared evidence ownership', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()
  const setPageSize = useCopyrightCasePurgePageSize()

  // no-mistakes-timeout-reason: two reviewed email cases and their bounded PostgreSQL and S3 pages
  it('keeps a shared object until both cases are purged', async () => {
    const pageSize = 2
    await setPageSize(pageSize)
    const sharedKey = `copyright-inbound/${randomUUID()}.pdf`
    const [first, second] = await Promise.all([
      createRetentionEmailCase(),
      createRetentionEmailCase(),
    ])
    for (const entry of [first, second]) {
      const aggregate = await getCopyrightNoticePrivateAggregate(entry.noticeId)
      const submissionId = aggregate?.submissions[0]?.id
      if (!submissionId) throw new Error('Email purge fixture submission is missing')
      await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
      await publishCopyrightCasePurgeCoverage(entry.noticeId)
      for (const key of entry.evidenceKeys) await bucket.put(key)
      await addRetentionArtifact(submissionId, sharedKey)
    }
    await bucket.put(sharedKey, { versions: 3, deleteMarker: true })

    await expect(purgeCopyrightCase(first.noticeId, PURGE_NOW)).resolves.toBe(true)
    expect(await bucket.countVersions(sharedKey)).toBe(4)
    expect((await readCopyrightCasePurgeFixtureObject(sharedKey))?.claimed).toBe(false)
    expect(await readCopyrightCasePurgeFixture(second.noticeId)).toMatchObject({
      live: true,
      artifactCount: 2,
    })

    // One private object and two pages of the shared object are three activations.
    await expect(purgeCopyrightCase(second.noticeId, PURGE_NOW)).resolves.toBe('more')
    await expect(purgeCopyrightCase(second.noticeId, PURGE_NOW)).resolves.toBe('more')
    await expect(purgeCopyrightCase(second.noticeId, PURGE_NOW)).resolves.toBe(false)
    await assertSharedObjectDeleted(sharedKey, await bucket.countVersions(sharedKey))
    await assertKeyReused(sharedKey)
  }, 30_000)

  // no-mistakes-timeout-reason: two copyright cases, live transaction lock wait, and storage cleanup
  it('keeps a storage object when another case attaches a reference during purge', async () => {
    const [purgingCase, attachingCase, threadIntake] = await Promise.all([
      createRetentionEmailCase(),
      createRetentionMinimalCase(),
      createRetentionParsedEmail('thread-race', { reply: true }),
    ])
    await linkCopyrightEmailIntakeToNotice({
      intakeId: threadIntake.id,
      noticeId: purgingCase.noticeId,
      linkKind: 'thread',
    })
    await rejectCopyrightEmailCorrespondence({
      currentUser: purgingCase.moderator,
      intakeId: threadIntake.id,
      kind: 'supplement',
      recommendationId: null,
      manualFallbackReason: 'Resolved before purge race.',
      rationale: 'No correspondence remains pending.',
    })
    await settleCopyrightCasePurgeFixtureActions(purgingCase.noticeId)
    await publishCopyrightCasePurgeCoverage(purgingCase.noticeId)
    for (const key of purgingCase.evidenceKeys) await bucket.put(key)
    const sharedKey = threadIntake.raw_storage_key
    await bucket.put(sharedKey)

    const locked = Promise.withResolvers<number>()
    const commit = Promise.withResolvers<void>()
    const restore = afterPostgresTransactionQueryForTest(
      '/* insertCopyrightEvidenceArtifact */',
      values => values.includes(attachingCase.submissionId),
      async query => {
        locked.resolve(await getTestPostgresBackendProcessId(query))
        await commit.promise
      },
    )
    const attach = addRetentionArtifact(attachingCase.submissionId, sharedKey)
    void attach
      .then(() => locked.reject(new Error('Attach committed before purge blocked on object lock')))
      .catch(locked.reject)
    try {
      const holderProcessId = await locked.promise
      await withTestOwnedPostgresWait(
        {
          holderProcessId,
          pool: 'write',
          lock: { kind: 'transaction' },
          queryMarker: '/* clearCopyrightCaseEmailIntakeObject */',
          releaseHolder: async () => commit.resolve(),
        },
        async waitForLock => {
          const purge = purgeCopyrightCase(purgingCase.noticeId, PURGE_NOW)
          await waitForLock(purge)
          commit.resolve()
          await expect(purge).resolves.toBe(true)
        },
      )
      await attach
    } finally {
      commit.resolve()
      restore()
    }

    expect(await readCopyrightCasePurgeFixture(purgingCase.noticeId)).toMatchObject({ live: false })
    expect(await readCopyrightCasePurgeFixture(attachingCase.noticeId)).toMatchObject({
      live: true,
      artifactCount: 1,
    })
    expect(await readCopyrightCasePurgeFixtureObject(sharedKey)).toMatchObject({ claimed: false })
    expect(await bucket.countVersions(sharedKey)).toBe(1)
  }, 30_000)
})
