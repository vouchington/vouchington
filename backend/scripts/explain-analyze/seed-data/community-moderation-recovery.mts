import { write } from '@data-stores/psql'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import { seedUuid } from './common.mts'

/**
 * An administrator-bypassed post with a community review and a classifier request for its current
 * content, so both request probes in the recovery read run. Recovery then returns before writing
 * or enqueueing anything. The post has a title, so the plan never reaches the experience,
 * bank-account or image text lookups.
 */
export async function seedCommunityModerationRecovery(): Promise<void> {
  const postId = seedUuid(0, '05')
  await write(
    `/* seedExplainData */ UPDATE posts
     SET has_creation_moderation_bypass = TRUE
     WHERE id = $1 AND has_creation_moderation_bypass = FALSE`,
    [postId],
  )
  await write(
    `/* seedExplainData */ INSERT INTO classifier_run_requests (classifier_id, post_id, input_sha256)
     SELECT classifier.id, post.id, post.llm_moderation_content_sha256
     FROM classifiers classifier
     CROSS JOIN posts post
     WHERE classifier.slug = $2 AND post.id = $1
     ON CONFLICT DO NOTHING`,
    [postId, COMMUNITY_MODERATION_CLASSIFIER_SLUG],
  )
}
