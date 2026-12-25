import type { QueryExecutor } from '@data-stores/psql'
import { EVAL_CASE_RUNS_SQL, EVAL_CASE_SKIP_REASON_SQL } from './case-eligibility.mts'
import type { PlannedCase } from './run-types.mts'

/** The cases a run is admitted over, one past the cap so an oversized suite is refused. */
export async function readAdmissionCases(
  query: QueryExecutor,
  {
    evalSetId,
    pilotCaseId,
    maxCases,
  }: { evalSetId: string; pilotCaseId: string | undefined; maxCases: number },
) {
  const { rows } = await query<
    PlannedCase & {
      source_visibility: string
      has_questions: boolean
      candidate_snapshot: {
        key: string
        candidateId?: string
        criteria?: { value: number; description: string }[]
      }[]
      expected_labels: string[]
    }
  >(
    `/* evalRunnerCases */
     SELECT c.id, c.source_visibility, c.priority, c.is_required AS required,
       c.has_candidates AS has_questions, c.candidate_snapshot, c.expected_labels
     FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
     LEFT JOIN posts p ON p.id = c.source_post_id
     LEFT JOIN rss_feed_items item ON item.id = c.source_rss_feed_item_id
     LEFT JOIN stories story ON story.id=c.source_story_id
     WHERE c.eval_set_id = $1 AND c.archived_at IS NULL AND s.archived_at IS NULL
       AND (s.grader_kind = 'classifier' OR (s.grader_kind IN ('topics', 'story_choice', 'story_post') AND s.community_id IS NULL))
       AND ($2::uuid IS NULL OR c.id = $2)
       AND ${EVAL_CASE_RUNS_SQL}
     ORDER BY c.id LIMIT $3`,
    [evalSetId, pilotCaseId ?? null, maxCases + 1],
  )
  return rows
}

/**
 * Whether a run over these cases has nothing to run only because rules' actions changed. Read after
 * `readAdmissionCases` returns no case, so the refusal can name the reason.
 */
export async function isEveryCaseLeftOutByRuleAction(
  query: QueryExecutor,
  {
    evalSetId,
    pilotCaseId,
    maxCases,
  }: { evalSetId: string; pilotCaseId: string | undefined; maxCases: number },
) {
  const { rows } = await query<{ every_rule_action_changed: boolean | null }>(
    `/* evalCaseSkipReasons */
     SELECT bool_and(skip_reason IS NOT DISTINCT FROM 'rule_action_changed') AS every_rule_action_changed
     FROM (
       SELECT ${EVAL_CASE_SKIP_REASON_SQL} AS skip_reason
       FROM eval_cases c JOIN eval_sets s ON s.id = c.eval_set_id
       LEFT JOIN posts p ON p.id = c.source_post_id
       LEFT JOIN rss_feed_items item ON item.id = c.source_rss_feed_item_id
       LEFT JOIN stories story ON story.id=c.source_story_id
       WHERE c.eval_set_id = $1 AND c.archived_at IS NULL AND s.archived_at IS NULL
         AND ($2::uuid IS NULL OR c.id = $2)
       LIMIT $3
     ) saved`,
    [evalSetId, pilotCaseId ?? null, maxCases],
  )
  return rows[0]?.every_rule_action_changed === true
}
