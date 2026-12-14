import type { HistoryCleanupOptions } from './cleanup-history-cursor.mts'
import { getMinUuidv7ForDate } from '@modules/utils'
import { isMonthlyHistoryKind } from './cleanup-history-cutoffs.mts'
import { cleanupHistoryPage } from './cleanup-history-page.mts'
import {
  HISTORY_KINDS,
  type HistoryKind,
  type HistoryCursor,
} from './cleanup-histories-candidates.mts'
import { assertPositiveInteger, normalizePositiveInteger } from './normalize-positive-integer.mts'
import { DEFAULT_BATCH_SIZE } from './cleanup-batches.mts'
import { getLongWindowLockRetryLimit } from './config.mts'
import { historyRunCutoff, type HistoryCleanupResult } from './cleanup-history-run.mts'
import { retryOnLockContention } from './retry-lock-contention.mts'
export type { HistoryKind } from './cleanup-histories-candidates.mts'
/** Every family gets an independent persisted raw-row cursor and a fixed end for each pass. */
export async function cleanupHistories(
  options: HistoryCleanupOptions,
  deferredFailures?: Error[],
): Promise<Record<HistoryKind, HistoryCleanupResult>> {
  const failures: Error[] = []
  const results = {} as Record<HistoryKind, HistoryCleanupResult>
  for (const kind of HISTORY_KINDS) {
    results[kind] = { scanned: 0, changed: 0, hasMore: false }
    if (options.kinds !== undefined && !options.kinds.includes(kind)) continue
    try {
      // no-mistakes-disable-next-line query-reached-per-item: fixed history-family sweep, each with its own persisted cursor and bounded page budget.
      results[kind] = await cleanupHistory(kind, options) // oxlint-disable-line no-await-in-loop -- independent bounded passes share the retention budget
    } catch (err) {
      failures.push(new Error(`History retention failed for ${kind}`, { cause: err }))
    }
  }
  if (deferredFailures) deferredFailures.push(...failures)
  else if (failures.length === 1) throw failures[0]
  else if (failures.length > 1) throw new AggregateError(failures, 'History retention failed')
  return results
}

async function cleanupHistory(kind: HistoryKind, options: HistoryCleanupOptions) {
  const batchSize = normalizePositiveInteger(options.batchSize, DEFAULT_BATCH_SIZE, 'batchSize')
  const maxBatches = assertPositiveInteger(options.maxBatches, 'maxBatches')
  const maxLockRetries =
    options.maxLockRetries ?? (isMonthlyHistoryKind(kind) ? getLongWindowLockRetryLimit() : 0)
  const now = options.now ?? new Date()
  const cutoff = await historyRunCutoff(kind, now)
  const limit = cutoff.noticeBudget
  let deferred = 0
  const lowerBoundId = options.lowerBoundDate ? getMinUuidv7ForDate(options.lowerBoundDate) : null
  const upperBoundId = options.upperBoundDate ? getMinUuidv7ForDate(options.upperBoundDate) : null
  let scanned = 0
  let changed = 0
  let hasMore = false
  let testCursor: HistoryCursor = { cursorId: null, releasedAt: null }
  const runPage = (cursor: HistoryCursor) =>
    retryOnLockContention(maxLockRetries, async () => ({
      result: await cleanupHistoryPage(
        kind,
        batchSize,
        cutoff,
        lowerBoundId,
        upperBoundId,
        cursor,
        options.persistentCursorForTest === true,
      ),
    }))
  try {
    /* oxlint-disable no-await-in-loop -- each page commits before the next read */
    for (let batch = 0; batch < maxBatches; batch++) {
      // no-mistakes-disable-next-line query-reached-per-item: each bounded page commits its deletes and checkpoint before the next keyset read.
      const page = await runPage(testCursor)
      scanned += page.scanned
      changed += page.changed
      deferred += page.deferred
      hasMore = page.hasMore
      testCursor = page
      if (!hasMore) break
    }
    /* oxlint-enable no-await-in-loop */
  } finally {
    // A retry resumes past committed pages even if a later checkpoint fails.
    if (deferred > 0) {
      console.info('review_dispute_history_budget_exceeded', { limit, deferred })
    }
  }
  return { scanned, changed, hasMore, ...(limit ? { noticeBudget: { limit, deferred } } : {}) }
}
