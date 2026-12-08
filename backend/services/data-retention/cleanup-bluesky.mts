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
  // no-mistakes-disable-next-line query-reached-per-item: at most maxBatches bounded pages of batchSize rows per run; a short page ends the run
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
  // no-mistakes-disable-next-line query-reached-per-item: at most maxBatches bounded pages of batchSize rows per run; a short page ends the run
  return runBoundedBatches(options, async batchSize =>
    deleteAbandonedBlueskyLinkSessionBatch(cutoffDate, batchSize, options.lowerBoundDate),
  )
}
