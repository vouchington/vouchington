import { pruneExpiredContributionAdmissions } from '@services/contribution-gating/admission'
import { pruneExpiredContributionAdmissionConsumptions } from '@services/contribution-gating/admission-quota'
import { pruneExpiredTopicImportAttempts } from '@services/user-import-export/topic-import-attempts'
import { getTopicImportAttemptDeletionBatchSize } from './config.mts'
import { runBoundedBatches } from './run-bounded-batches.mts'
import type { CleanupResult, ExpiryCleanupOptions } from './cleanup-run-shapes.mts'

export function cleanupExpiredContributionAdmissions(options: ExpiryCleanupOptions) {
  return cleanupExpiryPages(options, pruneExpiredContributionAdmissions)
}

export function cleanupExpiredContributionQuotaConsumptions(options: ExpiryCleanupOptions) {
  return cleanupExpiryPages(options, pruneExpiredContributionAdmissionConsumptions)
}

export function cleanupExpiredTopicImportAttempts(options: ExpiryCleanupOptions) {
  return cleanupExpiryPages(
    { ...options, batchSize: options.batchSize ?? getTopicImportAttemptDeletionBatchSize() },
    pruneExpiredTopicImportAttempts,
  )
}

function cleanupExpiryPages(
  options: ExpiryCleanupOptions,
  prunePage: typeof pruneExpiredContributionAdmissions,
): Promise<CleanupResult> {
  // Each call deletes one capped page and releases its locks. Only a full page warrants another.
  return runBoundedBatches(options, batchSize =>
    prunePage(options.now, batchSize, options.lowerBoundDate),
  )
}
