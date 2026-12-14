import { randomInt, randomUUID } from 'node:crypto'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { insertPostRevisionsForRetention } from '@voucha/test-helpers/content-history-retention'
import { createStripeEvent } from '@voucha/test-helpers/membership-stripe-fixtures'
import {
  createCompletedFiscalCancellation,
  paymentLedgerRecordExists,
  removeTerminalStripeWorkForRetention,
} from '@voucha/test-helpers/payment-ledger-retention'
import { seedStripeEventRetentionWork } from '@voucha/test-helpers/payment-operation-retention'
import { cleanupHistoryFixtureIds } from '@voucha/test-helpers/history-retention-cleanup'
import { readRemainingHistoryIds } from '@voucha/test-helpers/history-retention-reads'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import {
  interceptPostgresTransactionsForTest,
  rewritePostgresTransactionRowsForTest,
} from '@voucha/test-helpers/injected-postgres-transactions'
import { v7 as uuidv7 } from 'uuid'
import { describe, expect, it, onTestFinished } from 'vitest'
import { cleanupHistories } from '../cleanup-histories.mts'
import { cleanupPaymentLedgers } from '../cleanup-payment-ledgers.mts'

class LockContentionError extends Error {
  readonly code: string
  constructor(code: '55P03' | '40P01') {
    super(`Simulated lock contention (${code})`)
    this.code = code
  }
}

async function seedPostRevision(at: Date): Promise<string> {
  const user = await createTestUser()
  const postId = await insertTestPost({
    title: 'Retry lock contention',
    slug: `retry-lock-${randomUUID()}`,
    markdown: 'Lock retry test',
    createdById: user.id,
  })
  const id = uuidv7({ msecs: at.getTime() })
  await insertPostRevisionsForRetention(postId, [id])
  onTestFinished(() => cleanupHistoryFixtureIds('post_revisions', [id]))
  return id
}

describe('long-window lock contention retries', () => {
  it.each(['55P03', '40P01'] as const)(
    'retries monthly history cleanup in-run on %s and succeeds once contention clears',
    async code => {
      const year = randomInt(3000, 9000)
      const at = new Date(Date.UTC(year, 0, 1, 0, 0, 0, randomInt(900)))
      const id = await seedPostRevision(at)
      let remainingFailures = 2
      onTestFinished(
        interceptPostgresTransactionsForTest(transaction =>
          rejectQuery(
            transaction,
            statement =>
              statement.includes('deleteExpiredPostRevisions') && remainingFailures-- > 0,
            new LockContentionError(code),
          ),
        ),
      )

      const result = await cleanupHistories({
        kinds: ['post_revisions'],
        batchSize: 1,
        maxBatches: 1,
        maxLockRetries: 2,
        now: new Date(Date.UTC(year + 7, 0, 1)),
        lowerBoundDate: at,
        upperBoundDate: new Date(at.getTime() + 1),
      })

      expect(result.post_revisions).toEqual({ scanned: 1, changed: 1, hasMore: false })
      expect(await readRemainingHistoryIds('post_revisions', [id])).toEqual([])
    },
  )

  it('stops monthly history retries when maxLockRetries is exhausted', async () => {
    const year = randomInt(3000, 9000)
    const at = new Date(Date.UTC(year, 0, 1, 0, 0, 0, randomInt(900)))
    const id = await seedPostRevision(at)
    onTestFinished(
      interceptPostgresTransactionsForTest(transaction =>
        rejectQuery(
          transaction,
          statement => statement.includes('deleteExpiredPostRevisions'),
          new LockContentionError('55P03'),
        ),
      ),
    )

    await expect(
      cleanupHistories({
        kinds: ['post_revisions'],
        batchSize: 1,
        maxBatches: 1,
        maxLockRetries: 1,
        now: new Date(Date.UTC(year + 7, 0, 1)),
        lowerBoundDate: at,
        upperBoundDate: new Date(at.getTime() + 1),
      }),
    ).rejects.toThrow('History retention failed for post_revisions')
    expect(await readRemainingHistoryIds('post_revisions', [id])).toEqual([id])
  })

  it('does not retry monthly history cleanup on non-lock errors', async () => {
    const year = randomInt(3000, 9000)
    const at = new Date(Date.UTC(year, 0, 1, 0, 0, 0, randomInt(900)))
    const id = await seedPostRevision(at)
    let attempts = 0
    onTestFinished(
      interceptPostgresTransactionsForTest(transaction =>
        rejectQuery(
          transaction,
          statement => {
            if (!statement.includes('deleteExpiredPostRevisions')) return false
            attempts += 1
            return true
          },
          new Error('non-lock failure'),
        ),
      ),
    )

    await expect(
      cleanupHistories({
        kinds: ['post_revisions'],
        batchSize: 1,
        maxBatches: 1,
        maxLockRetries: 3,
        now: new Date(Date.UTC(year + 7, 0, 1)),
        lowerBoundDate: at,
        upperBoundDate: new Date(at.getTime() + 1),
      }),
    ).rejects.toThrow('History retention failed for post_revisions')
    expect(attempts).toBe(1)
    expect(await readRemainingHistoryIds('post_revisions', [id])).toEqual([id])
  })

  it('retries Stripe event ledger cleanup in-run on 55P03', async () => {
    const expiredAt = new Date(Date.UTC(new Date().getUTCFullYear() - 8, 11, 31, 12))
    const event = createStripeEvent('invoice.paid', { id: randomUUID(), object: 'invoice' })
    const eventId = await seedStripeEventRetentionWork(event, expiredAt, expiredAt)
    await removeTerminalStripeWorkForRetention(eventId)
    let remainingFailures = 1
    onTestFinished(
      interceptPostgresTransactionsForTest(transaction =>
        rejectQuery(
          transaction,
          statement =>
            statement.includes('deleteExpiredStripeEventLedgerPage') && remainingFailures-- > 0,
          new LockContentionError('55P03'),
        ),
      ),
    )

    const result = await cleanupPaymentLedgers({ batchSize: 1, maxBatches: 1 }, [eventId], {
      families: ['stripe_event'],
      maxLockRetries: 2,
    })

    expect(result).toEqual([{ family: 'stripe_event', scanned: 1, deleted: 1, hasMore: false }])
    await expect(paymentLedgerRecordExists('stripe_event', eventId)).resolves.toBe(false)
  })

  it('retries due membership operations skipped by FOR UPDATE SKIP LOCKED and succeeds once unlocked', async () => {
    const expiredAt = new Date(Date.UTC(new Date().getUTCFullYear() - 8, 11, 31, 12))
    const recoveredId = await createCompletedFiscalCancellation(expiredAt)

    let remainingMisses = 1
    onTestFinished(
      rewritePostgresTransactionRowsForTest(
        'lockExpiredMembershipOperationLedger',
        values => values[0] === recoveredId,
        rows => (remainingMisses-- > 0 ? [] : rows),
      ),
    )
    const recovered = await cleanupPaymentLedgers({ batchSize: 1, maxBatches: 1 }, [recoveredId], {
      families: ['membership_operation'],
      maxLockRetries: 2,
    })
    expect(recovered).toEqual([
      { family: 'membership_operation', scanned: 1, deleted: 1, hasMore: false },
    ])
    await expect(paymentLedgerRecordExists('membership_operation', recoveredId)).resolves.toBe(
      false,
    )
  })

  it('steps past a contended due membership operation on the final retry attempt', async () => {
    const expiredAt = new Date(Date.UTC(new Date().getUTCFullYear() - 8, 11, 31, 12))
    const contendedId = await createCompletedFiscalCancellation(expiredAt)

    let lockMissCalls = 0
    onTestFinished(
      rewritePostgresTransactionRowsForTest(
        'lockExpiredMembershipOperationLedger',
        values => values[0] === contendedId,
        () => {
          lockMissCalls += 1
          return []
        },
      ),
    )
    const contended = await cleanupPaymentLedgers({ batchSize: 1, maxBatches: 1 }, [contendedId], {
      families: ['membership_operation'],
      maxLockRetries: 1,
    })
    expect(lockMissCalls).toBe(2)
    expect(contended).toEqual([
      { family: 'membership_operation', scanned: 1, deleted: 0, hasMore: false },
    ])
    await expect(paymentLedgerRecordExists('membership_operation', contendedId)).resolves.toBe(true)
  })
})
