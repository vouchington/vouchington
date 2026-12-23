import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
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

/**
 * The CTE that records, beside the case `added` inserted, each rule of the community it scores and
 * the question asked. Admission reads these rows. A global set passes no community and adds none.
 */
export function caseRuleRows(
  communityId: string | null,
  candidates: readonly FrozenRuleCandidate[],
) {
  const rules = communityId ? candidates.filter(candidate => candidate.candidateId) : []
  return sql`, ruled AS (
    INSERT INTO eval_case_community_rules (eval_case_id, community_agent_prompt_id, rule_question)
    SELECT DISTINCT added.id, rule.id, frozen.rule_question
    FROM added CROSS JOIN unnest(
      ${rules.map(candidate => candidate.candidateId)}::uuid[],
      ${rules.map(candidate => candidate.ruleQuestion ?? 'breaks')}::community_rule_questions[]
    ) AS frozen(rule_id, rule_question)
    JOIN community_agent_prompts rule
      ON rule.id = frozen.rule_id AND rule.community_id = ${communityId}
  )`
}
