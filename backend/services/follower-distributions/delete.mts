import { write } from '@data-stores/psql'
import createError from 'http-errors'
import sql from 'sql-template-strings'

/** Keep the delivery ledger until retention so removing a share cannot reset the daily limit. */
export async function deleteShare(
  currentUserId: string,
  distributionId: string,
  target?: 'post_share' | 'rss_feed_item_share',
) {
  const { rowCount } = await write(sql`/* deleteShare */
    UPDATE follower_distributions
    SET deleted_at = CURRENT_TIMESTAMP, note = NULL,
      completed_at = CASE WHEN failed_at IS NULL THEN COALESCE(completed_at, CURRENT_TIMESTAMP) END
    WHERE id = ${distributionId} AND sender_user_id = ${currentUserId}
      AND action IN ('post_share', 'rss_feed_item_share')
      AND (${target ?? null}::follower_distribution_actions IS NULL OR action = ${target ?? null})
      AND deleted_at IS NULL
  `)
  if (!rowCount) throw createError(404, 'Share not found')
}
