import { describe, expect, it, onTestFinished } from 'vitest'
import {
  afterBoundedPostgresQueryForTest,
  afterPostgresTransactionQueryForTest,
} from '@voucha/test-helpers/injected-postgres-transactions'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import { useAutomaticProvisionalWithholding } from '@voucha/test-helpers/services/copyright-notices/automatic-withholding'
import { createRetentionEmailCase } from '@voucha/test-helpers/services/copyright-notices/retention-email-case'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import {
  publishCopyrightCasePurgeCoverage,
  readCopyrightCasePurgeFixture,
  settleCopyrightCasePurgeFixtureActions,
} from '@voucha/test-helpers/services/copyright-notices/retention-case-purge-fixture'
import { placeCopyrightCasePreservationHold } from './retention-review-closures.mts'
import { purgeCopyrightCase } from './retention-case-purge-page.mts'

const purgeNow = new Date('2100-01-01T12:00:00.000Z')

async function runOverlappingCaseTransactions<First, Second>(input: {
  noticeId: string
  firstMarker: string
  firstIsPurge?: boolean
  first: () => Promise<First>
  secondOutcome: () => Promise<Second>
}): Promise<[PromiseSettledResult<First>, PromiseSettledResult<Second>]> {
  const locked = Promise.withResolvers<number>()
  const released = Promise.withResolvers<void>()
  const afterQuery = input.firstIsPurge
    ? afterBoundedPostgresQueryForTest
    : afterPostgresTransactionQueryForTest
  const restore = afterQuery(
    input.firstMarker,
    values => values.includes(input.noticeId),
    async query => {
      locked.resolve(await getTestPostgresBackendProcessId(query))
      await released.promise
    },
  )
  onTestFinished(restore)
  const first = input.first()
  void first.then(
    () => locked.reject(new Error('Case work finished before it reached the expected statement')),
    () => {},
  )
  void first.catch(locked.reject)
  try {
    const holderProcessId = await locked.promise
    const [second] = await withTestOwnedPostgresWait(
      {
        holderProcessId,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker: '/* lockCopyrightNoticeForLegalWrite */',
        releaseHolder: async () => released.resolve(),
      },
      async waitForLock => {
        const second = input.secondOutcome()
        const settled = Promise.allSettled([second])
        await waitForLock(second)
        released.resolve()
        return settled
      },
    )
    const [firstResult] = await Promise.allSettled([first])
    return [firstResult, second!]
  } finally {
    released.resolve()
    await Promise.allSettled([first])
    restore()
  }
}

describe('case purge and preservation holds', () => {
  useAutomaticProvisionalWithholding()
  const bucket = useCopyrightEvidenceBucket()

  async function prepareCase() {
    const entry = await createRetentionEmailCase()
    await settleCopyrightCasePurgeFixtureActions(entry.noticeId)
    await publishCopyrightCasePurgeCoverage(entry.noticeId)
    for (const key of entry.evidenceKeys) await bucket.put(key)
    return entry
  }

  it('preserves evidence when a hold owns the case lock first', async () => {
    const entry = await prepareCase()
    const [hold, purge] = await runOverlappingCaseTransactions({
      noticeId: entry.noticeId,
      firstMarker: '/* placeCopyrightCasePreservationHold */',
      first: () =>
        placeCopyrightCasePreservationHold(entry.moderator, entry.noticeId, 'court_request'),
      secondOutcome: () => purgeCopyrightCase(entry.noticeId, purgeNow),
    })
    expect(hold).toMatchObject({ status: 'fulfilled', value: { id: expect.any(String) } })
    expect(purge).toEqual({ status: 'fulfilled', value: false })
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toMatchObject({ live: true })
    expect(await bucket.countVersions(entry.evidenceKeys[0]!)).toBe(1)
  })

  it('finishes the purge before the waiting hold can access the case', async () => {
    const entry = await prepareCase()
    const [purge, hold] = await runOverlappingCaseTransactions({
      noticeId: entry.noticeId,
      firstMarker: '/* readCopyrightCasePurgeEligibility */',
      firstIsPurge: true,
      first: () => purgeCopyrightCase(entry.noticeId, purgeNow),
      secondOutcome: () =>
        placeCopyrightCasePreservationHold(entry.moderator, entry.noticeId, 'court_request'),
    })
    expect(purge).toEqual({ status: 'fulfilled', value: true })
    expect(hold).toMatchObject({ status: 'rejected', reason: { status: 404 } })
    expect(await readCopyrightCasePurgeFixture(entry.noticeId)).toMatchObject({ live: false })
    expect(await bucket.countVersions(entry.evidenceKeys[0]!)).toBe(0)
  })
})
