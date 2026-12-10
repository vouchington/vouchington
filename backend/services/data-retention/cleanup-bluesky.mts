import {
  deleteAbandonedBlueskyLinkSessionBatch,
  deleteExpiredBlueskyHandoffBatch,
} from './abandoned-bluesky-sessions.mts'
import { runBoundedBatches } from './run-bounded-batches.mts'

type CleanupOptions = {
  batchSize?: number
  maxBatches: number
  lowerBoundDate?: Date
  now?: Date
}

type CleanupResult = {
  deleted: number
  hasMore: boolean
}

export async function cleanupExpiredBlueskyLinkCompletions(
  options: CleanupOptions,
): Promise<CleanupResult> {
  // no-mistakes-disable-next-line query-reached-per-item: One page spends its row budget on expired completions first, then gives the remainder to handoff-ready authorizations.
  return runBoundedBatches(options, async batchSize =>
    deleteExpiredBlueskyHandoffBatch(batchSize, {
      lowerBoundDate: options.lowerBoundDate,
      now: options.now,
    }),
  )
}

export async function cleanupAbandonedBlueskyLinkSessions(
  options: CleanupOptions,
): Promise<CleanupResult> {
  const cutoffDate = options.now ?? new Date()
  // no-mistakes-disable-next-line query-reached-per-item: Each page selects expired pending or claimed authorizations, locks their owners, and rechecks expiry before deleting.
  return runBoundedBatches(options, async batchSize =>
    deleteAbandonedBlueskyLinkSessionBatch(cutoffDate, batchSize, options.lowerBoundDate),
  )
}
