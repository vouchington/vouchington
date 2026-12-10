import type { TransactionQuery } from '@data-stores/psql'

/** Retain the operation/status history after clearing per-row execution scratch. */
export async function processTopicMergeCleanupPage(
  query: TransactionQuery,
  operationId: string,
  position: number,
  limit: number,
): Promise<{ position: number; hasMore: boolean }> {
  const values = [operationId, limit]
  let rowCount: number | null
  switch (position) {
    case 0:
      rowCount = (
        await query(
          `/* processTopicMergeCleanupPage */ WITH page AS MATERIALIZED (
      SELECT topic_id FROM topic_merge_parent_ancestors WHERE operation_id = $1::uuid
      ORDER BY topic_id LIMIT $2::integer
    ) DELETE FROM topic_merge_parent_ancestors target USING page
      WHERE target.operation_id = $1::uuid AND target.topic_id = page.topic_id`,
          values,
        )
      ).rowCount
      break
    case 1:
      rowCount = (
        await query(
          `/* processTopicMergeCleanupPage */ WITH page AS MATERIALIZED (
      SELECT user_id FROM topic_merge_metric_users WHERE operation_id = $1::uuid
      ORDER BY user_id LIMIT $2::integer
    ) DELETE FROM topic_merge_metric_users target USING page
      WHERE target.operation_id = $1::uuid AND target.user_id = page.user_id`,
          values,
        )
      ).rowCount
      break
    case 2:
      rowCount = (
        await query(
          `/* processTopicMergeCleanupPage */ WITH page AS MATERIALIZED (
      SELECT alias_id FROM topic_merge_operation_aliases WHERE operation_id = $1::uuid
      ORDER BY alias_id LIMIT $2::integer
    ) DELETE FROM topic_merge_operation_aliases target USING page
      WHERE target.operation_id = $1::uuid AND target.alias_id = page.alias_id`,
          values,
        )
      ).rowCount
      break
    default:
      return { position, hasMore: false }
  }
  return { position: rowCount ? position : position + 1, hasMore: true }
}
