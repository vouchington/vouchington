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
 * matched against a hold or remove rule. The caller has already ruled out text a person approved.
 * The rule's current action then applies in the caller's transaction, from the stored matches:
 * they outlive the run, and no classifier or provider is needed. A match acts only while its rule
 * keeps the wording and question it was made with, and never approves. When nothing applies, the
 * caller classifies it again if a rule was added, reworded or given an action that asks the other
 * question since the text was classified, or if a match no longer has its rule's wording or
 * question: a rule can change after its page was checked and before the whole check finished.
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
        LEFT JOIN classifier_run_request_matches matched ON matched.request_id = request.id
          AND matched.community_agent_prompt_id = rule.id
          AND matched.traversal = request.community_prompt_traversal
        WHERE rule.community_id = ${communityId} AND rule.deleted_at IS NULL
          AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
          AND (
            prompt.updated_at > request.community_prompt_completed_at
            OR matched.rule_text_sha256 <> sha256(convert_to(prompt.prompt, 'UTF8'))
            OR (matched.rule_question = 'fits') <> (rule.automod_action = 'approve')
          )
      ) AS rules_changed
    FROM classifier_run_requests request
    JOIN classifiers classifier ON classifier.id = request.classifier_id
    WHERE classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
      AND request.post_id = ${postId}
      AND request.input_sha256 = ${inputSha256}
      AND request.community_prompt_completed_at IS NOT NULL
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
