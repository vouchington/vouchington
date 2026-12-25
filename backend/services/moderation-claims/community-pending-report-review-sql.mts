import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Keyed EXISTS probes on `community_post_reviews` for whether a reported post is still waiting
 * for community review and whether that pending review is an automod hold.
 */
export function pendingCommunityReviewColumnsSql(): SQLStatement {
  return sql`
      CASE WHEN r.post_id IS NOT NULL AND (target_post.post_type IS NULL OR target_post.post_type != 'comment') THEN EXISTS (
        SELECT 1
        FROM community_post_reviews cpr_pending
        WHERE cpr_pending.community_id = target_post.community_id
          AND cpr_pending.post_id = target_post.id
          AND cpr_pending.approved_at IS NULL
          AND cpr_pending.rejected_at IS NULL
          AND cpr_pending.unpublished_at IS NULL
      ) ELSE false END AS target_pending_community_review,
      CASE WHEN r.post_id IS NOT NULL AND (target_post.post_type IS NULL OR target_post.post_type != 'comment') THEN EXISTS (
        SELECT 1
        FROM community_post_reviews cpr_held
        WHERE cpr_held.community_id = target_post.community_id
          AND cpr_held.post_id = target_post.id
          AND cpr_held.approved_at IS NULL
          AND cpr_held.rejected_at IS NULL
          AND cpr_held.unpublished_at IS NULL
          AND cpr_held.automod_action = 'hold'
      ) ELSE false END AS target_automod_held`
}
