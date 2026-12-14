import { beginTransaction } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { DEFAULT_BATCH_SIZE } from './cleanup-batches.mts'
import {
  HISTORY_KINDS,
  listRawCandidates,
  listResidualCandidate,
  type HistoryCursor,
  type HistoryKind,
} from './cleanup-histories-candidates.mts'
import { mutatePage } from './cleanup-histories-queries.mts'
import { getHistoryReferenceMonth, isMonthlyHistoryKind } from './cleanup-history-cutoffs.mts'
import {
  resolveHistoryCheckpointState,
  type HistoryCheckpoint,
  type HistoryCleanupOptions,
} from './cleanup-history-cursor.mts'
import { historyRunCutoff, type HistoryCleanupResult } from './cleanup-history-run.mts'
import { getLongWindowLockRetryLimit } from './config.mts'
import { assertPositiveInteger, normalizePositiveInteger } from './normalize-positive-integer.mts'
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
  try {
    /* oxlint-disable no-await-in-loop -- each page commits before the next read */
    for (let batch = 0; batch < maxBatches; batch++) {
      const { cursorId, releasedAt } = testCursor
      // no-mistakes-disable-next-line query-reached-per-item: each bounded page commits its deletes and checkpoint before the next keyset read, with bounded lock retries.
      const page = await retryOnLockContention(maxLockRetries, async () => ({
        result: await cleanupHistoryPage(
          kind,
          batchSize,
          cutoff,
          lowerBoundId,
          upperBoundId,
          { cursorId, releasedAt },
          options.persistentCursorForTest === true,
        ),
      }))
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

async function cleanupHistoryPage(
  kind: HistoryKind,
  batchSize: number,
  cutoff: { date: Date; now: Date; noticeBudget: number },
  lowerBoundId: string | null,
  upperBoundId: string | null,
  testCursor: HistoryCursor,
  persistentCursorForTest: boolean,
) {
  await using transaction = await beginTransaction()
  const persistent = lowerBoundId === null || persistentCursorForTest
  let { cursorId, releasedAt } = testCursor
  let sweepCutoffId = getMinUuidv7ForDate(cutoff.date)
  if (kind !== 'membership_lineage_bindings' && upperBoundId && upperBoundId < sweepCutoffId)
    sweepCutoffId = upperBoundId
  const referenceMonth = getHistoryReferenceMonth(kind, cutoff.now)
  let sweepMonth = referenceMonth
  if (persistent) {
    await transaction(
      `/* ensureHistoryRetentionCursor */
       INSERT INTO history_retention_cursors (cleanup_name)
       VALUES ($1::history_retention_cleanup_names) ON CONFLICT DO NOTHING`,
      [kind],
    )
    const { rows } = await transaction<HistoryCheckpoint>(
      `/* readHistoryRetentionCursor */
       SELECT cursor_id, cursor_released_at::text, sweep_cutoff_id, is_sweep_complete,
         sweep_reference_month_on::text AS sweep_reference_month_on
       FROM history_retention_cursors
       WHERE cleanup_name = $1::history_retention_cleanup_names`,
      [kind],
    )
    const [checkpoint] = rows
    if (!checkpoint) throw new Error(`${kind} history retention cursor is missing`)
    const resolved = resolveHistoryCheckpointState(checkpoint, sweepCutoffId, referenceMonth)
    if (resolved.skip) {
      return {
        scanned: 0,
        changed: 0,
        hasMore: false,
        cursorId: null,
        releasedAt: null,
        deferred: 0,
      }
    }
    ;({ cursorId, releasedAt, sweepMonth, sweepCutoffId } = resolved)
  }
  // Followed-at may be later than id; mutation checks its age within each raw page.
  const monotonic = persistent && kind === 'pending_user_import_requests'
  const residual =
    monotonic && cursorId
      ? await listResidualCandidate(transaction, kind, cursorId, sweepCutoffId, lowerBoundId)
      : []
  const forwardBudget = batchSize - residual.length
  const rows =
    forwardBudget > 0
      ? await listRawCandidates({
          query: transaction,
          kind,
          cursorId,
          cutoffId: sweepCutoffId,
          lowerBoundId,
          limit: forwardBudget + 1,
          releasedAt,
          upperBoundId,
        })
      : []
  const forwardIds = rows.slice(0, forwardBudget).map(row => row.id)
  const pageIds = [...residual.map(row => row.id), ...forwardIds]
  // Recheck after a residual hit; an empty probe leaves room for forward work.
  let hasMore = residual.length > 0 || rows.length > forwardBudget
  let scanned = pageIds.length
  let deferred = 0
  let changed = 0
  if (pageIds.length > 0) {
    // This transaction-local flag is accepted only by the named immutable history
    // tables; updates and all other tables still reject mutation.
    await transaction(
      `/* enableHistoryRetentionDelete */ SELECT set_config('app.history_retention_cleanup', 'on', true)`,
    )
    const result = await mutatePage(transaction, kind, pageIds, cutoff)
    changed = typeof result === 'number' ? result : result.changed
    scanned = typeof result === 'number' ? pageIds.length : result.scanned
    if (typeof result !== 'number') deferred = result.deferred
    hasMore ||= scanned < pageIds.length
  }
  const nextCursorId = monotonic
    ? (forwardIds.at(-1) ?? cursorId)
    : hasMore
      ? pageIds[scanned - 1]!
      : null
  const nextReleasedAt = hasMore ? (rows[scanned - 1]?.released_at ?? null) : null
  if (persistent) {
    const nextCutoffId = monotonic || hasMore ? sweepCutoffId : null
    const { rowCount } = await transaction(
      `/* checkpointHistoryRetentionCursor */
       UPDATE history_retention_cursors
       SET cursor_id = $2::uuid, sweep_cutoff_id = $3::uuid, is_sweep_complete = $4::boolean,
         sweep_reference_month_on = $5::date, cursor_released_at = $6::timestamptz
       WHERE cleanup_name = $1::history_retention_cleanup_names`,
      [kind, nextCursorId, nextCutoffId, !hasMore, sweepMonth, nextReleasedAt],
    )
    if (rowCount !== 1) throw new Error(`${kind} history retention checkpoint was not saved`)
  }
  await transaction.commit()
  return { scanned, changed, hasMore, deferred, cursorId: nextCursorId, releasedAt: nextReleasedAt }
}
