import { write } from '@data-stores/psql'
import { enqueueClassifierRunDispatcher } from '@queues/ai-agents/enqueues/classifier-run'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import sql from 'sql-template-strings'
import {
  CLASSIFIABLE_REVIEW,
  POST_HAS_MODERATION_TEXT,
  requestCommunityModerationRunForPost,
} from './moderation-run.mts'

/**
 * Re-requests the C8 run for a newly created post when no current request is armed yet. When the
 * creation transaction already armed it, one primary read confirms eligibility and only the
 * dispatcher enqueue runs.
 */
export async function recoverCommunityModerationRunForPost(postId: string): Promise<boolean> {
  const statement = sql`/* recoverCommunityModerationRunForPost */
    SELECT
      post.has_creation_moderation_bypass,
      (
        review.post_id IS NOT NULL
        AND `
    .append(CLASSIFIABLE_REVIEW)
    .append(' AND ')
    .append(POST_HAS_MODERATION_TEXT).append(sql`
      ) AS eligible,
      (
        EXISTS (
          SELECT 1
          FROM classifier_run_requests request
          JOIN classifiers classifier ON classifier.id = request.classifier_id
          WHERE classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
            AND request.post_id = post.id
            AND request.input_sha256 = post.llm_moderation_content_sha256
            AND request.stale_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1
          FROM classifier_run_requests request
          JOIN classifiers classifier ON classifier.id = request.classifier_id
          WHERE classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
            AND request.post_id = post.id
            AND request.input_sha256 <> post.llm_moderation_content_sha256
            AND request.run_settled_at IS NULL
            AND request.no_work_at IS NULL
            AND request.stale_at IS NULL
        )
      ) AS already_armed
    FROM posts post
    LEFT JOIN community_post_reviews review ON review.post_id = post.id
    WHERE post.id = ${postId}
      AND post.deleted_at IS NULL
    LIMIT 1`)
  const { rows } = await write<{
    has_creation_moderation_bypass: boolean
    eligible: boolean
    already_armed: boolean
  }>(statement)
  const row = rows[0]
  if (!row || row.has_creation_moderation_bypass || !row.eligible) return false
  if (row.already_armed) {
    await enqueueClassifierRunDispatcher({
      classifier: COMMUNITY_MODERATION_CLASSIFIER_SLUG,
      postId,
      rssFeedItemId: null,
    })
    return true
  }
  return requestCommunityModerationRunForPost(postId)
}
