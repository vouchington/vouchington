import sql, { type SQLStatement } from 'sql-template-strings'
import {
  moderatorReviewVersionSql,
  rejectionReasonVisibleSql,
} from '@services/communities/publications/get'

/** Requires the join from `pendingCommunityReviewJoinSql()`. */
export function pendingCommunityReviewColumnsSql(): SQLStatement {
  return sql`
      cpr_pending.post_id IS NOT NULL AS target_pending_community_review,
      COALESCE(cpr_pending.automod_action = 'hold', false) AS target_automod_held,
      `
    .append(rejectionReasonVisibleSql('target_post', 'cpr_pending'))
    .append(' AS rejection_reason_visible, CASE WHEN cpr_pending.post_id IS NOT NULL THEN ')
    .append(moderatorReviewVersionSql('target_post', 'cpr_pending'))
    .append(' END AS target_review_version')
}

/**
 * The review a reported post is still waiting on, if any. `post_id` is the primary key, so the
 * join adds no report rows. Append it after `reportTargetJoinsSql()`.
 */
export function pendingCommunityReviewJoinSql(): SQLStatement {
  return sql`
    LEFT JOIN community_post_reviews cpr_pending
      ON r.post_id IS NOT NULL
      AND (target_post.post_type IS NULL OR target_post.post_type != 'comment')
      AND cpr_pending.community_id = target_post.community_id
      AND cpr_pending.post_id = target_post.id
      AND cpr_pending.approved_at IS NULL
      AND cpr_pending.rejected_at IS NULL
      AND cpr_pending.unpublished_at IS NULL
  `
}
