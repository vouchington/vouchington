import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

export async function deleteAttemptBatch(
  transaction: TransactionQuery,
  kind: 'action_attempts' | 'delivery_attempts',
  ids: readonly string[],
  cutoff: Date,
): Promise<number> {
  const table =
    kind === 'action_attempts'
      ? 'copyright_notice_action_attempts'
      : 'copyright_notice_delivery_attempts'
  const resultTable =
    kind === 'action_attempts'
      ? 'copyright_notice_action_attempt_results'
      : 'copyright_notice_delivery_attempt_results'
  const terminalAt =
    kind === 'action_attempts'
      ? 'COALESCE(result.completed_at, result.stale_at, result.blocked_at, result.failed_at, result.abandoned_at)'
      : 'COALESCE(result.sent_at, result.failed_at, result.bounced_at, result.abandoned_at)'
  const distinctIds = [...new Set(ids)]
  const { rows } = await transaction<{ id: string }>(
    sql`/* selectExpiredCopyrightExecutionAttempts */
      SELECT matched.id
      FROM unnest(${distinctIds}::uuid[]) AS picked(id)
      CROSS JOIN LATERAL (
        SELECT attempt.id, attempt.work_item_id, attempt.attempt_number FROM `
      .append(table)
      .append(sql` attempt JOIN `)
      .append(resultTable)
      .append(sql` result ON result.attempt_id = attempt.id
        WHERE attempt.id = picked.id
          AND `)
      .append(terminalAt)
      .append(sql` <= ${cutoff}
        LIMIT 1
      ) matched
      WHERE matched.attempt_number < (
        SELECT newer.attempt_number FROM `)
      .append(table).append(sql` newer WHERE newer.work_item_id = matched.work_item_id
        ORDER BY newer.attempt_number DESC LIMIT 1
      )
      ORDER BY matched.id`),
  )
  const eligible = rows.map(row => row.id)
  if (eligible.length === 0) return 0
  await transaction(
    sql`/* deleteExpiredCopyrightExecutionResults */ DELETE FROM `
      .append(resultTable)
      .append(sql` WHERE attempt_id = ANY(${eligible}::uuid[])`),
  )
  const { rowCount } = await transaction(
    sql`/* deleteExpiredCopyrightExecutionAttempts */ DELETE FROM `
      .append(table)
      .append(sql` WHERE id = ANY(${eligible}::uuid[])`),
  )
  return rowCount ?? 0
}
