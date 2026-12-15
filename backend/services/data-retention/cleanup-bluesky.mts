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
  return cleanupBlueskyPages(options, { kind: 'completions' })
}

export async function cleanupAbandonedBlueskyLinkSessions(
  options: CleanupOptions,
): Promise<CleanupResult> {
  return cleanupBlueskyPages(options, { kind: 'sessions', cutoffDate: options.now ?? new Date() })
}

function cleanupBlueskyPages(
  options: CleanupOptions,
  target: { kind: 'completions' } | { kind: 'sessions'; cutoffDate: Date },
): Promise<CleanupResult> {
  // no-mistakes-disable-next-line query-reached-per-item: Each batch shares one row budget across completion and handoff deletes or expires sessions under owner locks. Only a full batch permits another pass, up to maxBatches.
  return runBoundedBatches(options, batchSize =>
    target.kind === 'sessions'
      ? deleteAbandonedBlueskyLinkSessionBatch(target.cutoffDate, batchSize, options.lowerBoundDate)
      : deleteExpiredBlueskyHandoffBatch(batchSize, {
          lowerBoundDate: options.lowerBoundDate,
          now: options.now,
        }),
  )
}
