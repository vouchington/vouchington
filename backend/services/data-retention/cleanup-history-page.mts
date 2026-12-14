import { beginTransaction } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import {
  listRawCandidates,
  listResidualCandidate,
  type HistoryCursor,
  type HistoryKind,
} from './cleanup-histories-candidates.mts'
import { mutatePage } from './cleanup-histories-queries.mts'
import { getHistoryReferenceMonth } from './cleanup-history-cutoffs.mts'
import type { HistoryCheckpoint } from './cleanup-history-cursor.mts'

export async function cleanupHistoryPage(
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
    cursorId = checkpoint.cursor_id
    releasedAt = checkpoint.cursor_released_at
    const { is_sweep_complete: sweepComplete, sweep_reference_month_on: month } = checkpoint
    if (referenceMonth !== null && sweepComplete && month === referenceMonth) {
      return {
        scanned: 0,
        changed: 0,
        hasMore: false,
        cursorId: null,
        releasedAt: null,
        deferred: 0,
      }
    }
    if (!sweepComplete && month) {
      sweepMonth = month
    }
    const priorCutoffId = checkpoint.sweep_cutoff_id
    if (
      priorCutoffId &&
      (!sweepComplete || (referenceMonth === null && priorCutoffId > sweepCutoffId))
    ) {
      sweepCutoffId = priorCutoffId
    }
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
