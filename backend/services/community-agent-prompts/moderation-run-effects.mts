import { write, type OwnedTransaction } from '@data-stores/psql'
import type { ClassifierRunLease, ClassifierRunOutcomes } from '@services/classifier-runs'
import { unpublishPostForAutomodFlag } from '@services/communities/publications/agent-moderate'
import { flagPostForAutomodReview } from '@services/communities/publications/automod-flag'
import type { CommunityAutomodAction } from '@voucha/types'
import sql from 'sql-template-strings'
import { isCommunityPromptFlagged } from './community-prompt-flagged.mts'
import type { CommunityModerationRunConfiguration } from './moderation-run-configuration.mts'
import { advanceCommunityModerationRequest } from './moderation-run-progress.mts'

export type CommunityModerationEffects = {
  flaggedPromptIds: readonly string[]
  /** The action selected from matching rules and applied to the post, or null if none was applied. */
  appliedAction: Exclude<CommunityAutomodAction, 'record_only'> | null
}

type PromptResult = { promptId: string; flagged: boolean; probability: number; upper: number }

/**
 * Applies the durable community moderation decision in the completion transaction: the per-prompt
 * `agent_moderations` projection first, then the strongest matched rule action after the final
 * page if a newly evaluated decision occurred and any page flagged the post. The action is read
 * here, not pinned in the run, so changing it never re-bills a classification.
 */
export async function applyCommunityModerationEffects(
  query: OwnedTransaction,
  lease: ClassifierRunLease<CommunityModerationRunConfiguration>,
  outcomes: ClassifierRunOutcomes<never>,
): Promise<CommunityModerationEffects> {
  const { postId } = lease.subject
  if (postId === null) throw new Error('community moderation run subject must be a post')
  const results = readPromptResults(outcomes)
  await recordAgentModerations(query, { postId, inputSha256: lease.inputSha256, results })
  const flaggedPromptIds = results.flatMap(result => (result.flagged ? [result.promptId] : []))
  const requestId = await advanceCommunityModerationRequest(query, {
    runId: lease.runId,
    postId,
    inputSha256: lease.inputSha256,
    nextCursor: lease.resolved.configuration.nextCursor,
    flaggedPromptIds,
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
  })
  return { flaggedPromptIds, appliedAction }
}

/** The final page may be a reused receipt; action still belongs to this traversal's new work. */
export async function applyCommunityModerationAction(
  query: OwnedTransaction,
  input: {
    requestId: string
    communityId: string
    postId: string
    inputSha256: Buffer
    actorId: string
  },
): Promise<CommunityModerationEffects['appliedAction']> {
  const winner = await readCommunityAutomodAction(query, input.communityId, input.requestId)
  if (!winner) return null
  const action = winner.automod_action
  const target = {
    agentModerationId: winner.id,
    communityId: input.communityId,
    postId: input.postId,
    contentSha256: input.inputSha256,
  }
  if (action === 'review_queue') {
    const flagged = await flagPostForAutomodReview(query, target)
    return flagged ? 'review_queue' : null
  }
  if (action === 'unpublish') {
    const removal = await unpublishPostForAutomodFlag(query, {
      ...target,
      moderationSystemUserId: input.actorId,
    })
    return removal === 'removed' ? 'unpublish' : null
  }
  return null
}

function readPromptResults(outcomes: ClassifierRunOutcomes<never>): PromptResult[] {
  const results: PromptResult[] = []
  for (const result of outcomes.remoteDecision?.results ?? []) {
    if (result.candidateKind !== 'community_prompt') {
      throw new Error('community moderation decision must hold only community prompt results')
    }
    results.push({
      promptId: result.communityPromptId,
      flagged: isCommunityPromptFlagged(result.probability, result.effectiveThresholds),
      probability: result.probability,
      upper: result.effectiveThresholds.upper,
    })
  }
  return results
}

/**
 * A rule edit can turn a prior non-match into a match for the same post digest. Keep the first
 * flagged result so the review can reference it without a replay overwriting its evidence.
 */
async function recordAgentModerations(
  query: OwnedTransaction,
  input: { postId: string; inputSha256: Buffer; results: readonly PromptResult[] },
): Promise<void> {
  if (input.results.length === 0) return
  const rows = input.results.map(result => ({
    prompt_id: result.promptId,
    flagged: result.flagged,
    results: {
      flagged: result.flagged,
      confidence_score: result.probability,
      confidence_threshold: result.upper,
    },
  }))
  await write(
    sql`/* recordCommunityModerationResults */
    WITH moderated AS (
      SELECT ${input.postId}::uuid AS post_id, ${input.inputSha256}::bytea AS input_sha256
    )
    INSERT INTO agent_moderations (post_id, input_sha256, prompt_id, agent_id, results, is_flagged)
    SELECT moderated.post_id, moderated.input_sha256, projected.prompt_id, prompt.agent_id,
      projected.results, projected.flagged
    FROM moderated
    CROSS JOIN jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
      AS projected(prompt_id uuid, flagged boolean, results jsonb)
    JOIN agent_prompts prompt ON prompt.id = projected.prompt_id
    ORDER BY moderated.post_id ASC NULLS LAST, moderated.input_sha256 ASC NULLS LAST,
      projected.prompt_id ASC NULLS LAST
    ON CONFLICT (post_id, input_sha256, prompt_id) DO UPDATE
      SET is_flagged = EXCLUDED.is_flagged, results = EXCLUDED.results
      WHERE EXCLUDED.is_flagged AND NOT agent_moderations.is_flagged
        AND agent_moderations.deleted_at IS NULL
    `,
    { query },
  )
}

type WinningModeration = { id: string; automod_action: CommunityAutomodAction }

async function readCommunityAutomodAction(
  query: OwnedTransaction,
  communityId: string,
  requestId: string,
): Promise<WinningModeration | null> {
  const { rows } = await query<WinningModeration>(sql`
    /* readCommunityAutomodAction */
    SELECT am.id, rule.automod_action
    FROM classifier_run_requests request
    JOIN classifier_run_request_matches matched ON matched.request_id = request.id
      AND matched.traversal = request.community_prompt_traversal
    JOIN community_agent_prompts rule ON rule.id = matched.community_agent_prompt_id
    JOIN agent_moderations am ON am.post_id = request.post_id AND am.prompt_id = rule.id
      AND am.input_sha256 = request.input_sha256 AND am.is_flagged IS TRUE AND am.deleted_at IS NULL
    WHERE request.id = ${requestId} AND rule.community_id = ${communityId}
      AND rule.deleted_at IS NULL AND rule.is_slot_allocated AND rule.deactivated_at IS NULL
    ORDER BY CASE automod_action WHEN 'unpublish' THEN 2 WHEN 'review_queue' THEN 1 ELSE 0 END DESC, am.id DESC
    LIMIT 1
  `)
  return rows[0] ?? null
}
