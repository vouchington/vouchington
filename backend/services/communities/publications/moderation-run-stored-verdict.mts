import type { TransactionQuery } from '@data-stores/psql'
import type { CurrentClassifierRunInput } from '@services/classifier-runs'
import { getModerationSystemUserId } from '@services/users/system-users'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import sql from 'sql-template-strings'
import { applyCommunityModerationAction } from './moderation-run-action.mts'

/** `applied`: a stored match withdrew the post. `rules-changed`: its text must be asked again. */
export type StoredCommunityVerdict = 'applied' | 'rules-changed' | null

/**
 * For a post whose content was just edited. The edit can return it to text a finished run already
 * matched against a hold or remove rule, without a moderator having approved that text. The rule's
 * current action then applies in the caller's transaction, from the stored matches: they outlive
 * the run, and no classifier or provider is needed. A match acts only while its rule keeps the
 * wording it was made against, and never approves. When nothing applies and a rule was added or
 * reworded since the text was classified, the caller classifies it again.
 */
export async function applyStoredCommunityVerdict(
  query: TransactionQuery,
  postId: string,
  { inputSha256, communityId }: CurrentClassifierRunInput,
): Promise<StoredCommunityVerdict> {
  if (!communityId) return null
  const { rows } = await query<{ id: string; rules_changed: boolean }>(sql`
    /* readFinishedCommunityModerationRequest */
    SELECT request.id, EXISTS (
        SELECT 1 FROM community_agent_prompts rule
        JOIN agent_prompts prompt ON prompt.id = rule.id AND prompt.deleted_at IS NULL
        WHERE rule.community_id = ${communityId} AND rule.deleted_at IS NULL
          AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
          AND prompt.updated_at > request.community_prompt_completed_at
      ) AS rules_changed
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
  if (!rows[0]) return null
  const applied = await applyCommunityModerationAction(query, {
    requestId: rows[0].id,
    communityId,
    postId,
    inputSha256,
    actorId: await getModerationSystemUserId(),
    allowApprove: false,
  })
  if (applied !== null) return 'applied'
  return rows[0].rules_changed ? 'rules-changed' : null
}
