import { createTestUserDirect } from '@voucha/test-helpers/entities/index'
import { releaseOpenPreservationHoldsForTest } from '@voucha/test-helpers/entities/user-legal-preservation-holds'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import { getTestPostgresBackendProcessId } from '@voucha/test-helpers/postgres-lock-wait'
import {
  readCaselessCopyrightReplay,
  readRetainedRepeatReviewRationales,
  seedExpiredCaselessCopyrightReplay,
  seedExpiredRepeatReview,
} from '@voucha/test-helpers/copyright-caseless-history'
import {
  bounceTestCopyrightEmailIntakeReply,
  declineTestCopyrightEmailIntake,
} from '@voucha/test-helpers/services/copyright-notices/declined-email-intake'
import { commitCopyrightEmailReceiptErasureMarker } from '@voucha/test-helpers/copyright-email-retention-state'
import { useCopyrightEvidenceBucket } from '@voucha/test-helpers/services/copyright-notices/retention-evidence-bucket'
import { placeCopyrightEmailReceiptPreservationHold } from './retention-receipt-preservation.mts'
import { getMinUuidv7ForDate } from '@modules/utils'
import { describe, expect, it, onTestFinished } from 'vitest'
import { placeUserPreservationHold } from '../users/preservation-holds.mts'
import { retireCopyrightCaselessHistoryPage } from './retention-caseless-history.mts'

function expiredFixtureTime(): Date {
  const date = new Date()
  date.setUTCFullYear(date.getUTCFullYear() - 7)
  return date
}

async function retireWhileHoldCommits(input: {
  rootId: string
  holdMarker: string
  retirementMarker: string
  placeHold: () => Promise<unknown>
  retire: () => ReturnType<typeof retireCopyrightCaselessHistoryPage>
}): Promise<void> {
  const locked = Promise.withResolvers<number>()
  const commit = Promise.withResolvers<void>()
  const restore = afterPostgresTransactionQueryForTest(
    input.holdMarker,
    values => values.includes(input.rootId),
    async query => {
      locked.resolve(await getTestPostgresBackendProcessId(query))
      await commit.promise
    },
  )
  const hold = input.placeHold()
  void hold
    .then(() => locked.reject(new Error('Hold committed before retirement could overlap it')))
    .catch(locked.reject)
  try {
    const holderProcessId = await locked.promise
    await withTestOwnedPostgresWait(
      {
        holderProcessId,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker: input.retirementMarker,
        releaseHolder: async () => commit.resolve(),
      },
      async waitForLock => {
        const retirement = input.retire()
        await waitForLock(retirement)
        commit.resolve()
        await retirement
      },
    ).catch((err: unknown) => {
      // Without the fence, retirement can finish before the hold. The caller checks the row.
      if (
        !(err instanceof Error) ||
        err.message !== 'Owned action settled without its native lock wait'
      )
        throw err
    })
  } finally {
    commit.resolve()
    restore()
    await hold
  }
}

describe('caseless copyright history retirement', () => {
  useCopyrightEvidenceBucket()
  it('retires only completed expired repeat-infringer reviews without a reference', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const [oldAccount, currentAccount, auditedAccount] = await Promise.all([
      createTestUserDirect(),
      createTestUserDirect(),
      createTestUserDirect(),
    ])
    const outcomeAt = expiredFixtureTime()
    const [unreferenced, referenced, audited] = await Promise.all([
      seedExpiredRepeatReview(oldAccount.id, reviewer.id, 'none', outcomeAt),
      seedExpiredRepeatReview(currentAccount.id, reviewer.id, 'current', outcomeAt),
      seedExpiredRepeatReview(auditedAccount.id, reviewer.id, 'audit', outcomeAt),
    ])
    await retireCopyrightCaselessHistoryPage(
      {
        family: 'repeatReviews',
        before: new Date().toISOString(),
        after: { id: getMinUuidv7ForDate(outcomeAt), outcomeAt: outcomeAt.toISOString() },
      },
      3,
    )
    await expect(
      readRetainedRepeatReviewRationales([unreferenced, referenced, audited]),
    ).resolves.toEqual([referenced, audited].toSorted())
  })

  it('keeps a repeat review when an account hold commits during retirement', async () => {
    const [admin, account] = await Promise.all([
      createTestUserDirect({ administrator: true }),
      createTestUserDirect(),
    ])
    const outcomeAt = expiredFixtureTime()
    const reviewId = await seedExpiredRepeatReview(account.id, admin.id, 'none', outcomeAt)
    onTestFinished(() => releaseOpenPreservationHoldsForTest([account.id], admin.id))
    await retireWhileHoldCommits({
      rootId: account.id,
      holdMarker: '/* placeUserPreservationHold */',
      retirementMarker: '/* lockCopyrightReviewRetirementAccounts */',
      placeHold: () => placeUserPreservationHold(admin, account.id, 'copyright-review-race'),
      retire: () =>
        retireCopyrightCaselessHistoryPage(
          {
            family: 'repeatReviews',
            before: new Date().toISOString(),
            after: { id: getMinUuidv7ForDate(outcomeAt), outcomeAt: outcomeAt.toISOString() },
          },
          1,
        ),
    })
    await expect(readRetainedRepeatReviewRationales([reviewId])).resolves.toEqual([reviewId])
  })

  it('retires unheld replay events and keeps the event held during retirement', async () => {
    const reviewer = await createTestUserDirect({ extraRoles: ['moderator'] })
    const [ordinary, protectedIntake] = await Promise.all([
      declineTestCopyrightEmailIntake(),
      declineTestCopyrightEmailIntake(),
    ])
    const replayAt = expiredFixtureTime()
    async function createExpiredReplay(intake: typeof ordinary) {
      await bounceTestCopyrightEmailIntakeReply(intake.intentId)
      await commitCopyrightEmailReceiptErasureMarker(intake.intakeId)
      return seedExpiredCaselessCopyrightReplay(intake.intentId, reviewer.id, replayAt)
    }
    const [expired, held] = await Promise.all([
      createExpiredReplay(ordinary),
      createExpiredReplay(protectedIntake),
    ])
    await retireWhileHoldCommits({
      rootId: protectedIntake.intakeId,
      holdMarker: '/* placeCopyrightEmailReceiptPreservationHold */',
      retirementMarker: '/* lockCaselessCopyrightLifecycleIntakes */',
      placeHold: () =>
        placeCopyrightEmailReceiptPreservationHold(
          reviewer,
          protectedIntake.intakeId,
          'court_request',
        ),
      retire: () =>
        retireCopyrightCaselessHistoryPage(
          {
            family: 'deliveryReplay',
            before: new Date().toISOString(),
            after: { id: getMinUuidv7ForDate(replayAt) },
          },
          2,
        ),
    })
    await expect(readCaselessCopyrightReplay(expired)).resolves.toBe(false)
    await expect(readCaselessCopyrightReplay(held)).resolves.toBe(true)
  })
})
