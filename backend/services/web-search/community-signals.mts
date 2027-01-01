import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Reads the stored vote tallies instead of every ballot. A news article's upvotes carry no time of
 * their own here, so it is dated by its publication.
 */
export function communitySignals({
  cutoff,
  cutoffId,
}: {
  cutoff: Date
  cutoffId: string
}): SQLStatement {
  return sql`
    direct_signals AS (
      SELECT vouch.object_id AS url_id, NULL::uuid AS user_id, 'vouched' AS signal,
        vouch.created_at AS at
      FROM relation__user__vouch__url vouch
      JOIN users voucher ON voucher.id = vouch.subject_id
      WHERE vouch.deleted_at IS NULL AND vouch.created_at >= ${cutoff}
        AND voucher.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM user_suspensions
          WHERE user_id = voucher.id AND lifted_at IS NULL
        )
      UNION ALL
      SELECT entry.url_id, NULL, 'listed', entry.created_at
      FROM community_list_urls entry
      JOIN communities community ON community.id = entry.community_id
      WHERE entry.removed_at IS NULL AND entry.id >= ${cutoffId}
        AND community.visibility = 'public'
        AND community.deleted_at IS NULL AND community.archived_at IS NULL
    ),
    linking_posts AS (
      -- Most posts hold no link, so the walk starts from the ones that do.
      SELECT link_post.id
      FROM posts link_post
      WHERE link_post.id >= ${cutoffId} AND link_post.post_type = 'link'
        AND link_post.deleted_at IS NULL
      UNION
      SELECT related.subject_id
      FROM relation__post__related__url related
      WHERE related.subject_id >= ${cutoffId}
        AND related.deleted_at IS NULL AND related.votes_score_net > 0
    ),
    post_signals AS (
      SELECT post.id AS post_id, NULL::uuid AS user_id, reason.signal, post.created_at AS at
      FROM linking_posts linking
      JOIN posts post ON post.id = linking.id
      CROSS JOIN LATERAL (
        SELECT 'posted' AS signal
        UNION ALL
        SELECT 'upvoted' WHERE post.votes_score_net > 0
      ) reason
      WHERE post.votes_score_net >= 0
    ),
    item_signals AS (
      SELECT item.id AS item_id, NULL::uuid AS user_id, 'upvoted' AS signal, item.published_at AS at
      FROM rss_feed_items item
      WHERE item.deleted_at IS NULL AND item.votes_score_net > 0
        AND item.published_at >= ${cutoff} AND item.published_at <= CURRENT_TIMESTAMP
    )`
}
