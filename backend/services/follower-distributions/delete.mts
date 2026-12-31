import { beginTransaction } from '@data-stores/psql'
import createError from 'http-errors'
import sql from 'sql-template-strings'

/** Keep the delivery ledger until retention so removing a share cannot reset the daily limit. */
export async function deleteShare(
  currentUserId: string,
  distributionId: string,
  target?: 'post_share' | 'rss_feed_item_share',
) {
  await using query = await beginTransaction()
  const { rows } = await query<{ action: string }>(sql`/* deleteShare */
    UPDATE follower_distributions
    SET deleted_at = CURRENT_TIMESTAMP, note = NULL,
      completed_at = CASE WHEN failed_at IS NULL THEN COALESCE(completed_at, CURRENT_TIMESTAMP) END
    WHERE id = ${distributionId} AND sender_user_id = ${currentUserId}
      AND action IN ('post_share', 'rss_feed_item_share')
      AND (${target ?? null}::follower_distribution_actions IS NULL OR action = ${target ?? null})
      AND deleted_at IS NULL
    RETURNING action
  `)
  if (!rows[0]) throw createError(404, 'Share not found')
  const statement =
    rows[0].action === 'post_share'
      ? sql`/* deleteShare:posts */ DELETE FROM post_feed_shares AS share`
      : sql`/* deleteShare:items */ DELETE FROM rss_feed_item_feed_shares AS share`
  statement.append(sql`
    USING follower_distribution_deliveries delivery
    WHERE delivery.distribution_id = ${distributionId}
      AND share.recipient_user_id = delivery.recipient_user_id
      AND share.id = delivery.delivery_id
  `)
  await query(statement)
  await query.commit()
}
