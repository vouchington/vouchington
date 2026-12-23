import type { TransactionQuery } from '@data-stores/psql'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import sql from 'sql-template-strings'

/**
 * Whether a finished run for the post's current text matched a hold or remove rule that the post,
 * still published, never received: an edit returned it to that text. A moderator's approval of that
 * exact text, or a platform override, settles it.
 */
export async function hasUnappliedCommunityVerdict(
  query: TransactionQuery,
  postId: string,
  inputSha256: Buffer,
): Promise<boolean> {
  const { rows } = await query(sql`
    /* hasUnappliedCommunityVerdict */
    SELECT 1
    FROM classifier_run_requests request
    JOIN classifiers classifier ON classifier.id = request.classifier_id
    JOIN community_post_reviews review ON review.post_id = request.post_id
    JOIN classifier_run_request_matches matched ON matched.request_id = request.id
      AND matched.traversal = request.community_prompt_traversal
    JOIN community_agent_prompts rule ON rule.id = matched.community_agent_prompt_id
      AND rule.community_id = review.community_id
    WHERE classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
      AND request.post_id = ${postId}
      AND request.input_sha256 = ${inputSha256}
      AND request.community_prompt_completed_at IS NOT NULL
      AND rule.automod_action IN ('hold', 'unpublish')
      AND rule.deleted_at IS NULL AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
      AND review.reviewed_content_sha256 IS DISTINCT FROM request.input_sha256
      AND review.platform_override_at IS NULL
    LIMIT 1
  `)
  return rows.length > 0
}

/** Lets the replay of the stored results act, as a new decision would, without paying again. */
export async function markCommunityVerdictUnapplied(
  query: TransactionQuery,
  postId: string,
  inputSha256: Buffer,
): Promise<void> {
  await query(sql`
    /* markCommunityVerdictUnapplied */
    UPDATE classifier_run_requests request
    SET has_new_community_prompt_decision = true
    FROM classifiers classifier
    WHERE classifier.id = request.classifier_id
      AND classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
      AND request.post_id = ${postId}
      AND request.input_sha256 = ${inputSha256}
  `)
}
