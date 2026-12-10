import { pruneExpiredContributionAdmissions } from '@services/contribution-gating/admission'
import { pruneExpiredContributionAdmissionConsumptions } from '@services/contribution-gating/admission-quota'
import { pruneExpiredTopicImportAttempts } from '@services/user-import-export/topic-import-attempts'
import { getTopicImportAttemptDeletionBatchSize } from './config.mts'
import { runBoundedBatches } from './run-bounded-batches.mts'
import type { CleanupResult, ExpiryCleanupOptions } from './cleanup-run-shapes.mts'

export async function cleanupExpiredContributionAdmissions(
  options: ExpiryCleanupOptions,
): Promise<CleanupResult> {
  // no-mistakes-disable-next-line query-reached-per-item: One transaction locks and deletes a capped expiry page of reservations without a live claim, then releases the reservation locks.
  return runBoundedBatches(options, async batchSize =>
    pruneExpiredContributionAdmissions(options.now, batchSize, options.lowerBoundDate),
  )
}

export async function cleanupExpiredContributionQuotaConsumptions(
  options: ExpiryCleanupOptions,
): Promise<CleanupResult> {
  // no-mistakes-disable-next-line query-reached-per-item: Each DELETE takes one capped page in consumption commit order. The deleted count determines whether to select another page.
  return runBoundedBatches(options, async batchSize =>
    pruneExpiredContributionAdmissionConsumptions(options.now, batchSize, options.lowerBoundDate),
  )
}

export async function cleanupExpiredTopicImportAttempts(
  options: ExpiryCleanupOptions,
): Promise<CleanupResult> {
  // no-mistakes-disable-next-line query-reached-per-item: Each DELETE takes one capped page of expired topic import attempts. A full page is the signal to repeat.
  return runBoundedBatches(
    {
      batchSize: options.batchSize ?? getTopicImportAttemptDeletionBatchSize(),
      maxBatches: options.maxBatches,
    },
    async batchSize =>
      pruneExpiredTopicImportAttempts(options.now, batchSize, options.lowerBoundDate),
  )
}
