import { registerPostCommitAction, write, type TransactionQuery } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'

/**
 * For post changes that capture no author. Once they commit, evicts the profile metrics of each
 * post's author with one lookup, so the author's next read counts the change.
 */
export function evictPostAuthorMetricsAfterCommit(
  query: TransactionQuery,
  postIds: readonly string[],
): void {
  if (postIds.length === 0) return
  registerPostCommitAction(query, async () => {
    // The primary: a replica may not have a post created by the transaction that just committed.
    const { rows } = await write<{ created_by_id: string }>(
      `/* evictPostAuthorMetrics */
      SELECT DISTINCT created_by_id
      FROM posts
      WHERE id = ANY($1::uuid[]) AND created_by_id IS NOT NULL`,
      [postIds],
    )
    if (rows.length > 0)
      await invalidate.profile_metrics_by_id(...rows.map(row => row.created_by_id))
  })
}
