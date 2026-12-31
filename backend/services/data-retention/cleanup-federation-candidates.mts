import { getMinUuidv7ForDate } from '@modules/utils'
import type {
  FederationRetentionPosition,
  FederationRetentionQuery,
} from './cleanup-federation.types.mts'

export async function listRetentionCandidates(
  query: FederationRetentionQuery,
  cutoffAt: Date,
  profileCutoffAt: Date,
  limit: number,
): Promise<FederationRetentionPosition[]> {
  const { rows } = await query<{ id: string }>(
    `/* listFollowerDistributionRetentionCandidates */
     SELECT id FROM follower_distributions
     WHERE id < $1::uuid AND (completed_at IS NOT NULL OR failed_at IS NOT NULL)
       AND (action IN ('post_send', 'rss_feed_item_send') OR failed_at IS NOT NULL
         OR deleted_at IS NOT NULL OR id < $3::uuid)
       -- A send's note is read through its ledger. Keep the parent out of the
       -- deletion page until the last recipient's notification is gone.
       AND (note IS NULL OR action NOT IN ('post_send', 'rss_feed_item_send')
         OR NOT EXISTS (
           SELECT 1
           FROM follower_distribution_deliveries delivery
           JOIN notifications notification
             ON notification.user_id = delivery.recipient_user_id
            AND notification.id = delivery.delivery_id
           WHERE delivery.distribution_id = follower_distributions.id
             AND notification.deleted_at IS NULL
         ))
     ORDER BY id LIMIT $2`,
    [getMinUuidv7ForDate(cutoffAt), limit, getMinUuidv7ForDate(profileCutoffAt)],
  )
  return rows.map(row => ({ id: row.id }))
}
