import {
  DATA_RETENTION_MAX_VALUES,
  getLongWindowLockRetryLimit,
  type DataRetentionLimits,
} from './config.mts'
import { cleanupStripeEventPage } from './cleanup-payment-stripe-events.mts'
import { cleanupMembershipOperationPage } from './cleanup-payment-membership-operations.mts'
import { cleanupMembershipReversalCasePage } from './cleanup-payment-reversal-cases.mts'
import { retryOnLockContention } from './retry-lock-contention.mts'

export const PAYMENT_LEDGER_FAMILIES = [
  'stripe_event',
  'membership_operation',
  'membership_reversal_case',
] as const

export type PaymentLedgerFamily = (typeof PAYMENT_LEDGER_FAMILIES)[number]
export type PaymentLedgerCleanupPage = {
  family: PaymentLedgerFamily
  scanned: number
  deleted: number
  hasMore: boolean
}
export type PaymentLedgerCleanupOptions = {
  families?: readonly PaymentLedgerFamily[]
  maxLockRetries?: number
  deferDependentFamilies?: boolean
}

/** Oldest expired UUIDs are reconsidered on each monthly pass; no permanent replay row survives. */
export async function cleanupPaymentLedgers(
  limits: DataRetentionLimits,
  recordIds?: readonly string[],
  options?: PaymentLedgerCleanupOptions,
): Promise<PaymentLedgerCleanupPage[]> {
  if (
    !Number.isSafeInteger(limits.batchSize) ||
    limits.batchSize < 1 ||
    limits.batchSize > DATA_RETENTION_MAX_VALUES.batch_size ||
    !Number.isSafeInteger(limits.maxBatches) ||
    limits.maxBatches < 1 ||
    limits.maxBatches > DATA_RETENTION_MAX_VALUES.max_batches_per_run
  )
    throw new RangeError('Payment ledger retention requires positive limits')
  if (recordIds && recordIds.length > limits.batchSize)
    throw new RangeError('Scoped payment ledger cleanup must fit one page')
  // A UTC fiscal year becomes erasable after the next seven whole years have ended.
  const fiscalCutoff = new Date(Date.UTC(new Date().getUTCFullYear() - 7, 0, 1))
  const families = options?.families ?? PAYMENT_LEDGER_FAMILIES
  const maxLockRetries = options?.maxLockRetries ?? getLongWindowLockRetryLimit()
  const results: PaymentLedgerCleanupPage[] = []
  for (const family of families) {
    if (
      options?.deferDependentFamilies &&
      family === 'membership_reversal_case' &&
      results.some(entry => entry.family === 'membership_operation' && entry.hasMore)
    ) {
      results.push({ family, scanned: 0, deleted: 0, hasMore: false })
      continue
    }
    const result: PaymentLedgerCleanupPage = { family, scanned: 0, deleted: 0, hasMore: false }
    /* oxlint-disable no-await-in-loop -- each bounded transaction commits before the next oldest-id page. */
    for (let batch = 0; batch < (recordIds ? 1 : limits.maxBatches); batch++) {
      // no-mistakes-disable-next-line query-reached-per-item: each ledger family commits at most maxBatches transactions, with at most batchSize + 1 candidate rows read and batchSize physical rows deleted per page.
      const page = await retryOnLockContention(maxLockRetries, async (_attempt, isFinalAttempt) => {
        const outcome = await cleanupPaymentLedgerPage(
          family,
          limits.batchSize,
          fiscalCutoff,
          recordIds,
          isFinalAttempt,
        )
        return { result: outcome, retry: outcome.contended }
      })
      result.scanned += page.scanned
      result.deleted += page.deleted
      result.hasMore = page.hasMore
      if (!page.hasMore) break
    }
    /* oxlint-enable no-await-in-loop */
    results.push(result)
  }
  return results
}

async function cleanupPaymentLedgerPage(
  family: PaymentLedgerFamily,
  pageSize: number,
  fiscalCutoff: Date,
  recordIds: readonly string[] | undefined,
  allowAdvanceOnContention: boolean,
): Promise<{ scanned: number; deleted: number; hasMore: boolean; contended: boolean }> {
  if (family === 'stripe_event') {
    const page = await cleanupStripeEventPage(pageSize, fiscalCutoff, recordIds)
    return { ...page, contended: false }
  }
  return family === 'membership_operation'
    ? cleanupMembershipOperationPage(pageSize, fiscalCutoff, recordIds, allowAdvanceOnContention)
    : cleanupMembershipReversalCasePage(pageSize, fiscalCutoff, recordIds, allowAdvanceOnContention)
}
