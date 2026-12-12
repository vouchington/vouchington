import { cleanupHistoryPage } from './cleanup-history-page.mts'
import { getMinUuidv7ForDate } from '@modules/utils'
import { reviewDisputeHistoryRetentionConfig } from './review-dispute-history-config.mts'
import { historyCutoffFor } from './cleanup-history-cutoffs.mts'
import { assertPositiveInteger, normalizePositiveInteger } from './normalize-positive-integer.mts'
import { DEFAULT_BATCH_SIZE } from './cleanup-batches.mts'
import { dataRetentionConfig, readDataRetentionField } from './config.mts'
import { HISTORY_KINDS, type HistoryKind } from './cleanup-histories-candidates.mts'
export type { HistoryKind } from './cleanup-histories-candidates.mts'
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

/** Every family gets an independent persisted raw-row cursor and a fixed end for each pass. */
export async function cleanupHistories(
  options: HistoryCleanupOptions,
): Promise<Record<HistoryKind, HistoryCleanupResult>> {
  const results = {} as Record<HistoryKind, HistoryCleanupResult>
  const failures: Error[] = []
  for (const kind of HISTORY_KINDS) {
    if (options.kinds !== undefined && !options.kinds.includes(kind)) {
      results[kind] = { scanned: 0, changed: 0, hasMore: false }
      continue
    }
    try {
      // no-mistakes-disable-next-line query-reached-per-item: fixed history-family sweep, each with its own persisted cursor and bounded page budget.
      results[kind] = await cleanupHistory(kind, options) // oxlint-disable-line no-await-in-loop -- independent bounded passes share the daily retention budget
    } catch (err) {
      failures.push(new Error(`History retention failed for ${kind}`, { cause: err }))
    }
  }
  if (failures.length === 1) throw failures[0]
  if (failures.length > 1) throw new AggregateError(failures, 'History retention failed')
  return results
}

async function cleanupHistory(kind: HistoryKind, options: HistoryCleanupOptions) {
  const batchSize = normalizePositiveInteger(options.batchSize, DEFAULT_BATCH_SIZE, 'batchSize')
  const maxBatches = assertPositiveInteger(options.maxBatches, 'maxBatches')
  const now = options.now ?? new Date()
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
  const cutoff = { date: historyCutoffFor(kind, now), now, noticeBudget }
  let deferred = 0
  const lowerBoundId = options.lowerBoundDate ? getMinUuidv7ForDate(options.lowerBoundDate) : null
  const upperBoundId = options.upperBoundDate ? getMinUuidv7ForDate(options.upperBoundDate) : null
  let scanned = 0
  let changed = 0
  let hasMore = false
  let testCursorId: string | null = null
  /* oxlint-disable no-await-in-loop -- each page commits its mutation with its checkpoint */
  for (let batch = 0; batch < maxBatches; batch++) {
    const page = await cleanupHistoryPage(
      kind,
      batchSize,
      cutoff,
      lowerBoundId,
      upperBoundId,
      testCursorId,
      options.persistentCursorForTest === true,
    )
    scanned += page.scanned
    changed += page.changed
    deferred += page.deferred
    hasMore = page.hasMore
    testCursorId = page.cursorId
    if (!hasMore) break
  }
  /* oxlint-enable no-await-in-loop */
  return {
    scanned,
    changed,
    hasMore,
    ...(dispute ? { noticeBudget: { limit: noticeBudget, deferred } } : {}),
  }
}
