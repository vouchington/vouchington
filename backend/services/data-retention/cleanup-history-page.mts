import { beginTransaction } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getHistoryReferenceMonth } from './cleanup-history-cutoffs.mts'
import {
  hasMonotonicEligibility,
  listRawCandidates,
  listResidualCandidate,
  type HistoryKind,
} from './cleanup-histories-candidates.mts'
import { mutatePage } from './cleanup-histories-queries.mts'

export async function cleanupHistoryPage(
  kind: HistoryKind,
  batchSize: number,
  cutoff: { date: Date; now: Date; noticeBudget: number },
  lowerBoundId: string | null,
  upperBoundId: string | null,
  testCursorId: string | null,
  persistentCursorForTest: boolean,
) {
  await using transaction = await beginTransaction()
  const persistent = lowerBoundId === null || persistentCursorForTest
  let cursorId = testCursorId
  let sweepCutoffId = getMinUuidv7ForDate(
    kind === 'membership_lineage_bindings' ? cutoff.now : cutoff.date,
  )
  if (upperBoundId && upperBoundId < sweepCutoffId) sweepCutoffId = upperBoundId
  const referenceMonth = getHistoryReferenceMonth(kind, cutoff.now)
  const monthly = referenceMonth !== null
  let sweepMonth = referenceMonth
  if (persistent) {
    await transaction(
      `/* ensureHistoryRetentionCursor */
       INSERT INTO history_retention_cursors (cleanup_name)
       VALUES ($1::history_retention_cleanup_names) ON CONFLICT DO NOTHING`,
      [kind],
    )
    const { rows } = await transaction<{
      cursor_id: string | null
      sweep_cutoff_id: string | null
      is_sweep_complete: boolean
      sweep_reference_month_on: string | null
    }>(
      `/* readHistoryRetentionCursor */
       SELECT cursor_id, sweep_cutoff_id, is_sweep_complete,
         sweep_reference_month_on::text AS sweep_reference_month_on
       FROM history_retention_cursors
       WHERE cleanup_name = $1::history_retention_cleanup_names`,
      [kind],
    )
    if (!rows[0]) throw new Error(`${kind} history retention cursor is missing`)
    cursorId = rows[0].cursor_id
    const sweepComplete = rows[0].is_sweep_complete
    if (
      referenceMonth !== null &&
      sweepComplete &&
      rows[0].sweep_reference_month_on === referenceMonth
    ) {
      return { scanned: 0, changed: 0, hasMore: false, cursorId: null, deferred: 0 }
    }
    if (!sweepComplete && rows[0].sweep_reference_month_on) {
      sweepMonth = rows[0].sweep_reference_month_on
    }
    const priorCutoffId = rows[0].sweep_cutoff_id
    if (priorCutoffId && (!sweepComplete || (!monthly && priorCutoffId > sweepCutoffId))) {
      sweepCutoffId = priorCutoffId
    }
  }
  // Followed-at may be later than id; mutation checks its age within each raw page.
  const monotonic = persistent && hasMonotonicEligibility(kind)
  const residual =
    monotonic && cursorId
      ? await listResidualCandidate(transaction, kind, cursorId, sweepCutoffId, lowerBoundId)
      : []
  const forwardBudget = batchSize - residual.length
  const rows =
    forwardBudget > 0
      ? await listRawCandidates(
          transaction,
          kind,
          cursorId,
          sweepCutoffId,
          lowerBoundId,
          forwardBudget + 1,
        )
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
  if (persistent) {
    const { rowCount } = await transaction(
      `/* checkpointHistoryRetentionCursor */
       UPDATE history_retention_cursors
       SET cursor_id = $2::uuid, sweep_cutoff_id = $3::uuid, is_sweep_complete = $4::boolean,
         sweep_reference_month_on = $5::date
       WHERE cleanup_name = $1::history_retention_cleanup_names`,
      [kind, nextCursorId, monotonic || hasMore ? sweepCutoffId : null, !hasMore, sweepMonth],
    )
    if (rowCount !== 1) throw new Error(`${kind} history retention checkpoint was not saved`)
  }
  await transaction.commit()
  return { scanned, changed, hasMore, deferred, cursorId: nextCursorId }
}
