import { registerPostCommitAction, write, type OwnedTransaction } from '@data-stores/psql'
import type { ClassifierRunLease, ClassifierRunOutcomes } from '@services/classifier-runs'
import type { CommunityRuleQuestion } from '@voucha/types/entities/community-moderation-classifier'
import {
  applyCommunityModerationAction,
  type AppliedCommunityAutomodAction,
} from '@services/communities/publications/moderation-run-action'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import { isCommunityPromptFlagged } from './community-prompt-flagged.mts'
import type { CommunityModerationRunConfiguration } from './moderation-run-configuration.mts'
import { advanceCommunityModerationRequest } from './moderation-run-progress.mts'

export type CommunityModerationEffects = {
  flaggedPromptIds: readonly string[]
  /** The action selected from matching rules and applied to the post, or null if none was applied. */
  appliedAction: AppliedCommunityAutomodAction
}

type PromptResult = {
  promptId: string
  question: CommunityRuleQuestion
  flagged: boolean
  probability: number
  upper: number
}

/**
 * Applies the durable community moderation decision in the completion transaction: the per-prompt
 * `agent_moderations` projection first, then the strongest matched rule action after the final
 * page if a newly evaluated decision occurred and any page flagged the post. The action is read
 * here. The run pins only the question the action asks, so changing between actions that ask the
 * same question never re-bills a classification.
 */
export async function applyCommunityModerationEffects(
  query: OwnedTransaction,
  lease: ClassifierRunLease<CommunityModerationRunConfiguration>,
  outcomes: ClassifierRunOutcomes<never>,
): Promise<CommunityModerationEffects> {
  const { postId } = lease.subject
  if (postId === null) throw new Error('community moderation run subject must be a post')
  const results = readPromptResults(outcomes, lease.resolved.configuration.prompts)
  await recordAgentModerations(query, { postId, inputSha256: lease.inputSha256, results })
  const flaggedPromptIds = results.flatMap(result => (result.flagged ? [result.promptId] : []))
  const requestId = await advanceCommunityModerationRequest(query, {
    runId: lease.runId,
    postId,
    inputSha256: lease.inputSha256,
    nextCursor: lease.resolved.configuration.nextCursor,
    flaggedPrompts: lease.resolved.configuration.prompts.filter(prompt =>
      flaggedPromptIds.includes(prompt.id),
    ),
    newDecision: outcomes.remoteDecision !== null,
  })
  if (!requestId) return { flaggedPromptIds, appliedAction: null }
  const { communityId, actorId } = lease.resolved.configuration
  const appliedAction = await applyCommunityModerationAction(query, {
    requestId,
    communityId,
    postId,
    inputSha256: lease.inputSha256,
    actorId,
    allowApprove: true,
  })
  return { flaggedPromptIds, appliedAction }
}

function readPromptResults(
  outcomes: ClassifierRunOutcomes<never>,
  prompts: CommunityModerationRunConfiguration['prompts'],
): PromptResult[] {
  const questions = new Map(prompts.map(prompt => [prompt.id, prompt.question]))
  const results: PromptResult[] = []
  for (const result of outcomes.remoteDecision?.results ?? []) {
    if (result.candidateKind !== 'community_prompt') {
      throw new Error('community moderation decision must hold only community prompt results')
    }
    const question = questions.get(result.communityPromptId)
    if (!question) throw new Error('community moderation result must answer a pinned prompt')
    results.push({
      promptId: result.communityPromptId,
      question,
      flagged: isCommunityPromptFlagged(result.probability, result.effectiveThresholds),
      probability: result.probability,
      upper: result.effectiveThresholds.upper,
    })
  }
  return results
}

/**
 * Keep the first result for each post, content digest and rule, with two exceptions. A later
 * flagged result replaces an unflagged one: an edited rule can match text it had passed, and the
 * action it then takes needs that result to show in Recent actions. An answer to the other
 * question is recorded as a new row and the stored one is soft-deleted: it no longer says anything
 * about the rule, and the votes and labels people gave it must not be read as judging the new one.
 */
async function recordAgentModerations(
  query: OwnedTransaction,
  input: { postId: string; inputSha256: Buffer; results: readonly PromptResult[] },
): Promise<void> {
  if (input.results.length === 0) return
  const rows = input.results.map(result => ({
    prompt_id: result.promptId,
    flagged: result.flagged,
    rule_question: result.question,
    results: {
      flagged: result.flagged,
      confidence_score: result.probability,
      confidence_threshold: result.upper,
    },
  }))
  const { rows: superseded } = await write<{ id: string }>(
    sql`/* supersedeCommunityModerationResults */
    UPDATE agent_moderations am
    SET deleted_at = CURRENT_TIMESTAMP
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
      AS projected(prompt_id uuid, rule_question community_rule_questions)
    WHERE am.post_id = ${input.postId}
      AND am.prompt_id = projected.prompt_id
      AND am.input_sha256 = ${input.inputSha256}
      AND am.deleted_at IS NULL
      AND am.rule_question IS DISTINCT FROM projected.rule_question
    RETURNING am.id
    `,
    { query },
  )
  if (superseded.length > 0) {
    // A cached election would still accept a vote on the replaced answer, and drop it silently.
    registerPostCommitAction(query, () =>
      invalidate.agent_moderation_elections(...superseded.map(row => row.id)),
    )
  }
  await write(
    sql`/* recordCommunityModerationResults */
    WITH moderated AS (
      SELECT ${input.postId}::uuid AS post_id, ${input.inputSha256}::bytea AS input_sha256
    )
    INSERT INTO agent_moderations (post_id, input_sha256, prompt_id, agent_id, results, is_flagged, rule_question)
    SELECT moderated.post_id, moderated.input_sha256, projected.prompt_id, prompt.agent_id,
      projected.results, projected.flagged, projected.rule_question
    FROM moderated
    CROSS JOIN jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
      AS projected(prompt_id uuid, flagged boolean, results jsonb, rule_question community_rule_questions)
    JOIN agent_prompts prompt ON prompt.id = projected.prompt_id
    ORDER BY moderated.post_id ASC NULLS LAST, moderated.input_sha256 ASC NULLS LAST,
      projected.prompt_id ASC NULLS LAST
    ON CONFLICT (post_id, prompt_id, input_sha256) WHERE deleted_at IS NULL DO UPDATE
      SET results = EXCLUDED.results, is_flagged = EXCLUDED.is_flagged
      WHERE agent_moderations.is_flagged IS FALSE AND EXCLUDED.is_flagged
        AND agent_moderations.rule_question IS NOT DISTINCT FROM EXCLUDED.rule_question
    `,
    { query },
  )
}
