import { write, type OwnedTransaction, type QueryExecutor } from '@data-stores/psql'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'
import { CLASSIFIER_MAX_PROMPT_CANDIDATES } from '@services/classifiers/decision-result-limits'
import sql from 'sql-template-strings'
import type { ActiveCommunityAgentPromptCursor } from './get-active-prompts.mts'

/** Only an explicit live request may reserve a page; settled traversal is terminal until rearmed. */
export async function communityModerationRequestReady(
  query: QueryExecutor,
  postId: string,
  inputSha256: Buffer,
): Promise<boolean> {
  const { rows } = await query(sql`
    /* communityModerationRequestReady */
    SELECT 1 FROM classifier_run_requests request
    JOIN classifiers classifier ON classifier.id = request.classifier_id
    WHERE classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
      AND request.post_id = ${postId}
      AND request.input_sha256 = ${inputSha256}
      AND request.no_work_at IS NULL
      AND request.stale_at IS NULL
      AND request.community_prompt_completed_at IS NULL
    LIMIT 1
  `)
  return rows.length > 0
}

/** Advances one settled page's request in the same transaction that completes or replays it. */
export async function advanceCommunityModerationRequest(
  query: OwnedTransaction,
  input: {
    runId: string
    postId: string
    inputSha256: Buffer
    nextCursor: ActiveCommunityAgentPromptCursor | null
    flaggedPromptIds: readonly string[]
    newDecision: boolean
  },
): Promise<string | null> {
  const { rows } = await query<{
    id: string
    has_new_community_prompt_decision: boolean
  }>(sql`
    /* advanceCommunityModerationRequest */
    WITH advanced AS (
      UPDATE classifier_run_requests request
      SET cursor_community_prompt_activated_at = ${input.nextCursor?.activatedAt ?? null}::timestamptz,
        cursor_community_prompt_id = ${input.nextCursor?.id ?? null}::uuid,
        has_new_community_prompt_decision = request.has_new_community_prompt_decision OR ${input.newDecision},
        community_prompt_completed_at = CASE
          WHEN ${input.nextCursor === null} THEN COALESCE(request.community_prompt_completed_at, clock_timestamp())
          ELSE NULL END,
        run_identity_id = CASE WHEN ${input.nextCursor !== null} THEN NULL ELSE request.run_identity_id END,
        run_settled_at = CASE WHEN ${input.nextCursor !== null} THEN NULL ELSE request.run_settled_at END
      WHERE request.run_identity_id = ${input.runId}
        AND request.input_sha256 = ${input.inputSha256}
        AND request.post_id = ${input.postId}
        AND request.community_prompt_completed_at IS NULL
      RETURNING id, community_prompt_traversal, has_new_community_prompt_decision
    ), recorded AS (
      INSERT INTO classifier_run_request_matches (request_id, community_agent_prompt_id, traversal)
      SELECT advanced.id, rule.id, advanced.community_prompt_traversal
      FROM advanced
      JOIN community_agent_prompts rule ON rule.id = ANY(${input.flaggedPromptIds}::uuid[])
      ORDER BY advanced.id, rule.id
      ON CONFLICT (request_id, community_agent_prompt_id) DO UPDATE SET traversal = EXCLUDED.traversal
    )
    SELECT id, has_new_community_prompt_decision FROM advanced LIMIT 1
  `)
  // Only a completed traversal with new work can act, even if the final page was replayed.
  return input.nextCursor === null && rows[0]?.has_new_community_prompt_decision ? rows[0].id : null
}

/** Reusing an exact completed page must restore traversal state after reapproval. */
export async function replayCompletedCommunityModerationPage(
  query: OwnedTransaction,
  input: {
    runId: string
    postId: string
    inputSha256: Buffer
    nextCursor: ActiveCommunityAgentPromptCursor | null
    decisionBatchId: string | null
  },
): Promise<string | null> {
  let flaggedPromptIds: string[] = []
  if (input.decisionBatchId) {
    const { rows } = await query<{ community_prompt_id: string }>(sql`
      /* replayCompletedCommunityModerationPage:flagged */
      SELECT result.community_prompt_id FROM community_prompt_classifier_results result
        WHERE result.batch_id = ${input.decisionBatchId}
          AND result.probability > result.effective_upper_threshold
        ORDER BY result.community_prompt_id
        LIMIT ${CLASSIFIER_MAX_PROMPT_CANDIDATES}
    `)
    flaggedPromptIds = rows.map(row => row.community_prompt_id)
  }
  return advanceCommunityModerationRequest(query, {
    ...input,
    flaggedPromptIds,
    newDecision: false,
  })
}

/** A completed page's follow-on is already durable; the queue admission is best effort. */
export async function hasPendingCommunityModerationPage(
  postId: string,
  inputSha256: Buffer,
): Promise<boolean> {
  const { rows } = await write(sql`
    /* hasPendingCommunityModerationPage */
    SELECT 1 FROM classifier_run_requests request
    JOIN classifiers classifier ON classifier.id = request.classifier_id
    WHERE classifier.slug = ${COMMUNITY_MODERATION_CLASSIFIER_SLUG}
      AND request.post_id = ${postId}
      AND request.input_sha256 = ${inputSha256}
      AND request.run_settled_at IS NULL
      AND request.no_work_at IS NULL
      AND request.stale_at IS NULL
    LIMIT 1
  `)
  return rows.length > 0
}
