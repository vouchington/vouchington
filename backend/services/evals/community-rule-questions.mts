import type { QueryExecutor } from '@data-stores/psql'
import {
  communityRuleQuestion,
  type CommunityRuleQuestion,
} from '@voucha/types/entities/community-moderation-classifier'
import type { CommunityAutomodAction } from '@voucha/types'

/** A frozen candidate that names a community rule; `ruleQuestion` absent means `breaks`. */
type FrozenRuleCandidate = { candidateId?: string; ruleQuestion?: CommunityRuleQuestion }

/**
 * Freezes onto each candidate the question its rule's action asks now. Run admission leaves a saved
 * case out once that rule's action asks the other one.
 */
export async function freezeCommunityRuleQuestions<T extends FrozenRuleCandidate>(
  communityId: string,
  candidates: readonly T[],
  { query }: { query: QueryExecutor },
): Promise<(T & FrozenRuleCandidate)[]> {
  const ids = [...new Set(candidates.flatMap(({ candidateId }) => candidateId ?? []))]
  if (ids.length === 0) return [...candidates]
  const { rows } = await query<{ id: string; automod_action: CommunityAutomodAction }>(
    `/* evalCommunityRuleQuestions */
     SELECT id, automod_action FROM community_agent_prompts
     WHERE community_id = $1 AND id = ANY($2::uuid[]) ORDER BY id LIMIT $3`,
    [communityId, ids, ids.length],
  )
  const fits = new Set(
    rows.flatMap(row => (communityRuleQuestion(row.automod_action) === 'fits' ? [row.id] : [])),
  )
  return candidates.map(candidate =>
    candidate.candidateId && fits.has(candidate.candidateId)
      ? { ...candidate, ruleQuestion: 'fits' }
      : candidate,
  )
}
