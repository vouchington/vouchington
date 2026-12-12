import { reviewDisputeHistoryRetentionConfig } from './review-dispute-history-config.mts'
import { historyCutoffFor } from './cleanup-history-cutoffs.mts'
import { dataRetentionConfig, readDataRetentionField } from './config.mts'
import type { HistoryKind } from './cleanup-histories-candidates.mts'
export type HistoryCleanupResult = {
  scanned: number
  changed: number
  hasMore: boolean
  noticeBudget?: { limit: number; deferred: number }
}
export type HistoryCleanupOptions = {
  kinds?: readonly HistoryKind[]
  batchSize?: number
  maxBatches: number
  now?: Date
  /** Isolates a test's synthetic UUIDv7 range without changing the production checkpoint. */
  lowerBoundDate?: Date
  upperBoundDate?: Date
  /** Exercises the durable cursor inside a synthetic, owned range. */
  persistentCursorForTest?: boolean
}

export async function historyRunCutoff(kind: HistoryKind, now: Date) {
  if (kind === 'review_dispute_lifecycle_changes') {
    await Promise.all([
      reviewDisputeHistoryRetentionConfig.waitForInitialization(),
      dataRetentionConfig.waitForInitialization(),
    ])
  } else if (kind === 'ai_usage_records' || kind === 'mcp_call_audit_events') {
    await dataRetentionConfig.waitForInitialization()
  }
  const dispute = kind === 'review_dispute_lifecycle_changes'
  const noticeBudget = dispute ? readDataRetentionField('batch_size') : 0
  return { date: historyCutoffFor(kind, now), now, noticeBudget }
}
