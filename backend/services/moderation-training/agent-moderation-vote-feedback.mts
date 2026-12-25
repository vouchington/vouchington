import type { ModerationTrainingEvidence } from './types.mts'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { read, type QueryOptions } from '@data-stores/psql'
import { agentModerationMarksProblemSql } from '@data-stores/psql/agent-moderation-sql'
import { recordModerationTrainingFeedback } from './feedback.mts'

export async function recordAgentModerationVoteTrainingFeedback(
  input: {
    trainingEvidence: ModerationTrainingEvidence
    actorUserId: string
    agentModerationId: string
    score: number | null
  },
  options?: QueryOptions,
): Promise<void> {
  const context = await getAgentModerationTrainingContext(input.agentModerationId, options)
  assert(context, 404, 'Agent moderation not found')
  const score = input.score ?? 0
  await recordModerationTrainingFeedback(
    {
      trainingEvidence: input.trainingEvidence,
      sourceType: 'agent_moderation_vote',
      eventType: 'agent_accuracy_voted',
      label: getAgentModerationVoteLabel(score, context.flags_problem),
      humanAction:
        score === 1 ? 'accuracy_upvote' : score === -1 ? 'accuracy_downvote' : 'accuracy_unvote',
      actorUserId: input.actorUserId,
      communityId: context.community_id,
      postId: context.post_id,
      agentModerationId: input.agentModerationId,
      metadata: { score: input.score },
    },
    options,
  )
}

async function getAgentModerationTrainingContext(
  agentModerationId: string,
  options?: QueryOptions,
): Promise<{ post_id: string; community_id: string | null; flags_problem: boolean } | null> {
  // A vote on a match that marks no problem, such as an Approve rule match, judges a pass.
  const { rows } = await read<{
    post_id: string
    community_id: string | null
    flags_problem: boolean
  }>(
    sql`/* getAgentModerationTrainingContext */
    SELECT am.post_id, COALESCE(p.community_id, cap.community_id) AS community_id,
      `.append(agentModerationMarksProblemSql()).append(sql` AS flags_problem
    FROM agent_moderations am
    JOIN posts p ON p.id = am.post_id
    LEFT JOIN community_agent_prompts cap ON cap.id = am.prompt_id
    WHERE am.id = ${agentModerationId}
    LIMIT 1`),
    undefined,
    options,
  )
  return rows[0] ?? null
}

function getAgentModerationVoteLabel(score: number, flagsProblem: boolean) {
  if (score === 0) return 'not_applicable'
  if (flagsProblem) return score === 1 ? 'true_positive' : 'false_positive'
  return score === 1 ? 'true_negative' : 'false_negative_candidate'
}
