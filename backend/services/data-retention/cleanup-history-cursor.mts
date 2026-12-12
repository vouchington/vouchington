import type { TransactionQuery } from '@data-stores/psql'
import type { HistoryKind } from './cleanup-histories-candidates.mts'

export async function readHistoryRetentionCursor(transaction: TransactionQuery, kind: HistoryKind) {
  await transaction(
    `/* ensureHistoryRetentionCursor */
       INSERT INTO history_retention_cursors (cleanup_name)
       VALUES ($1::history_retention_cleanup_names) ON CONFLICT DO NOTHING`,
    [kind],
  )
  const { rows } = await transaction<{
    cursor_id: string | null
    cursor_released_at: string | null
    sweep_cutoff_id: string | null
    is_sweep_complete: boolean
    sweep_reference_month_on: string | null
  }>(
    `/* readHistoryRetentionCursor */
       SELECT cursor_id, cursor_released_at::text, sweep_cutoff_id, is_sweep_complete,
         sweep_reference_month_on::text AS sweep_reference_month_on
       FROM history_retention_cursors
       WHERE cleanup_name = $1::history_retention_cleanup_names`,
    [kind],
  )
  if (!rows[0]) throw new Error(`${kind} history retention cursor is missing`)
  return rows[0]
}
