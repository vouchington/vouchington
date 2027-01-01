import { getMinUuidv7ForDate } from '@modules/utils'
import type {
  FederationRetentionPosition,
  FederationRetentionQuery,
} from './cleanup-federation.types.mts'

export async function deleteRetentionCandidates(
  query: FederationRetentionQuery,
  cutoffAt: Date,
  candidates: FederationRetentionPosition[],
  childLimit: number,
): Promise<{ deleted: number; childrenDeleted: number }> {
  const ids = candidates.map(candidate => candidate.id)
  // Processing locks the parent and stops permanently at terminal state. Neither
  // child set can grow after selection. The primary keys order each page.
  // Consume ctids within the same statement to avoid a hash join scanning the
  // entire target table for a small page.
  const cutoff = getMinUuidv7ForDate(cutoffAt)
  const deliveries = await query(
    `/* deleteExpiredFollowerDeliveries */
     WITH page AS (
       SELECT ctid AS row_id, recipient_user_id, delivery_id FROM follower_distribution_deliveries
       WHERE distribution_id = ANY($1::uuid[])
       ORDER BY distribution_id, recipient_user_id LIMIT $2
     ), removed_posts AS (
       DELETE FROM post_feed_shares AS share USING page
       WHERE share.recipient_user_id = page.recipient_user_id AND share.id = page.delivery_id
     ), removed_items AS (
       DELETE FROM rss_feed_item_feed_shares AS share USING page
       WHERE share.recipient_user_id = page.recipient_user_id AND share.id = page.delivery_id
     )
     DELETE FROM follower_distribution_deliveries
     WHERE ctid = ANY (ARRAY(SELECT row_id FROM page))`,
    [ids, childLimit],
  )
  const remaining = childLimit - (deliveries.rowCount ?? 0)
  let childrenDeleted = deliveries.rowCount ?? 0
  if (remaining > 0) {
    const recipients = await query(
      `/* deleteExpiredFollowerSelectedRecipients */
       WITH page AS (
         SELECT ctid AS row_id FROM follower_distribution_selected_recipients
         WHERE distribution_id = ANY($1::uuid[])
         ORDER BY distribution_id, recipient_user_id LIMIT $2
       )
       DELETE FROM follower_distribution_selected_recipients
       WHERE ctid = ANY (ARRAY(SELECT row_id FROM page))`,
      [ids, remaining],
    )
    childrenDeleted += recipients.rowCount ?? 0
  }
  // A separate statement sees both deletes before the cascading foreign keys fire.
  const { rowCount } = await query(
    `/* deleteExpiredFollowerDistributions */
     WITH page AS (
       SELECT id FROM follower_distributions
       WHERE id = ANY($1::uuid[]) AND id < $2::uuid
         AND (completed_at IS NOT NULL OR failed_at IS NOT NULL)
       ORDER BY id LIMIT $3
     ) DELETE FROM follower_distributions target USING page WHERE target.id = page.id
       AND (target.completed_at IS NOT NULL OR target.failed_at IS NOT NULL)
       AND target.id < $2::uuid
       AND NOT EXISTS (SELECT 1 FROM follower_distribution_deliveries WHERE distribution_id = target.id)
       AND NOT EXISTS (SELECT 1 FROM follower_distribution_selected_recipients WHERE distribution_id = target.id)`,
    [ids, cutoff, ids.length],
  )
  return { deleted: rowCount ?? 0, childrenDeleted }
}
