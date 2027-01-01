import sql from 'sql-template-strings'

// Retention removes each feed row and its ledger entry in the same statement.
// Until then a withdrawn share must disappear before ordering and pagination.
export function activeShare(alias: 'post_feed_shares' | 'share') {
  return sql` AND NOT EXISTS (
    SELECT 1 FROM follower_distribution_deliveries delivery
    JOIN follower_distributions distribution ON distribution.id = delivery.distribution_id
    WHERE delivery.recipient_user_id = `
    .append(alias)
    .append(sql`.recipient_user_id
      AND delivery.delivery_id = `)
    .append(alias).append(sql`.id
      AND distribution.deleted_at IS NOT NULL
  )`)
}
