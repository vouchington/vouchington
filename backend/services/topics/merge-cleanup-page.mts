import type { TransactionQuery } from '@data-stores/psql'

const pages = [
  { table: 'topic_merge_parent_ancestors', key: 'topic_id' },
  { table: 'topic_merge_metric_users', key: 'user_id' },
  { table: 'topic_merge_operation_aliases', key: 'alias_id' },
] as const

/** Retain the operation/status history after clearing per-row execution scratch. */
export async function processTopicMergeCleanupPage(
  query: TransactionQuery,
  operationId: string,
  position: number,
  limit: number,
): Promise<{ position: number; hasMore: boolean }> {
  const page = pages[position]
  if (!page) return { position, hasMore: false }
  const { rowCount } = await query(
    `/* processTopicMergeCleanupPage */ WITH page AS MATERIALIZED (
      SELECT ${page.key} FROM ${page.table} WHERE operation_id = $1::uuid
      ORDER BY ${page.key} LIMIT $2::integer
    ) DELETE FROM ${page.table} target USING page
      WHERE target.operation_id = $1::uuid AND target.${page.key} = page.${page.key}`,
    [operationId, limit],
  )
  return { position: rowCount ? position : position + 1, hasMore: true }
}
