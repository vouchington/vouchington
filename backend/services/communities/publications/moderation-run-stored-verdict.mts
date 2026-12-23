import type { TransactionQuery } from '@data-stores/psql'
import type { CurrentClassifierRunInput } from '@services/classifier-runs'
import { getModerationSystemUserId } from '@services/users/system-users'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import sql from 'sql-template-strings'
import { applyCommunityModerationAction } from './moderation-run-action.mts'

/**
 * For a published post whose content was just edited. The edit can return it to text a finished run
 * already matched against a hold or remove rule, without a moderator having approved that text. The
 * rule's current action then applies in the caller's transaction, from the stored matches: they
 * outlive the run, and no classifier or provider is needed. Returns whether an action applied.
 */
export async function applyStoredCommunityVerdict(
  query: TransactionQuery,
  postId: string,
  { inputSha256, communityId }: CurrentClassifierRunInput,
): Promise<boolean> {
  if (!communityId) return false
  const { rows } = await query<{ id: string }>(sql`
    /* readFinishedCommunityModerationRequest */
    SELECT request.id
    FROM classifier_run_requests request
    JOIN classifiers classifier ON classifier.id = request.classifier_id
    JOIN community_post_reviews review ON review.post_id = request.post_id
    WHERE classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
      AND request.post_id = ${postId}
      AND request.input_sha256 = ${inputSha256}
      AND request.community_prompt_completed_at IS NOT NULL
      AND review.reviewed_content_sha256 IS DISTINCT FROM request.input_sha256
    LIMIT 1
  `)
  if (!rows[0]) return false
  const applied = await applyCommunityModerationAction(query, {
    requestId: rows[0].id,
    communityId,
    postId,
    inputSha256,
    actorId: await getModerationSystemUserId(),
  })
  return applied !== null
}
