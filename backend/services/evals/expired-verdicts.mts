import type { TransactionQuery } from '@data-stores/psql'
import type { FrozenCandidateSnapshot } from './freeze-candidates.mts'
import type { HistoryRow, Attempt } from './run-types.mts'
import { EVAL_CASE_SOURCE_DELETED_AT_SQL, EVAL_CASE_SOURCE_JOINS_SQL } from './case-eligibility.mts'

type Grade = Pick<Attempt, 'prompt_version_id' | 'eval_case_id' | 'attempt_number' | 'passed'>

// Case expiry deletes the entire attempt, including possible quotations. Preserve only
// the pass, fail and error outcomes needed for the original score, never calibration inputs.
export async function restoreExpiredVerdicts(
  query: TransactionQuery,
  run: HistoryRow,
  labels: { id: string }[],
  observations: Grade[],
) {
  if (labels.length === run.planned_cases.length) return observations
  const live = new Set(labels.map(row => row.id))
  const positions = run.planned_cases.flatMap((row, i) => (live.has(row.id) ? [] : [i + 1]))
  const { rows } = await query<Omit<Grade, 'eval_case_id'> & { case_position: number }>(
    `/* expiredEvalVerdicts */
     SELECT arm.prompt_version_id, v.case_position, v.attempt_number, v.has_passed AS passed
     FROM eval_run_arms arm JOIN eval_run_arm_verdicts v ON v.eval_run_arm_id = arm.id
     WHERE arm.eval_run_id = $1 AND v.case_position = ANY($2::integer[])
     ORDER BY arm.id, v.case_position, v.attempt_number LIMIT $3`,
    [run.id, positions, positions.length * run.arms.length * run.attempts_per_arm],
  )
  return [
    ...observations.filter(row => live.has(row.eval_case_id)),
    ...rows.map(row => ({ ...row, eval_case_id: run.planned_cases[row.case_position - 1]!.id })),
  ]
}

export function caseDisplayLabels(run: HistoryRow, labels: { id: string; label: string }[]) {
  const displayLabels = new Map(labels.map(c => [c.id, c.label]))
  return Object.fromEntries(
    run.planned_cases.map(({ id }) => [id, displayLabels.get(id) ?? '[source deleted]']),
  )
}

// Topic names are our own taxonomy, so they stay readable after a case's source is deleted.
export function topicDisplayNames(labels: { candidate_snapshot: FrozenCandidateSnapshot }[]) {
  return Object.fromEntries(
    labels.flatMap(row =>
      row.candidate_snapshot.map(({ key, title, topicType }) => [
        key,
        { name: title, ...(topicType ? { topic_type: topicType } : {}) },
      ]),
    ),
  )
}

export async function readCaseLabels(
  query: TransactionQuery,
  setId: string,
  run: HistoryRow,
  { withCandidates }: { withCandidates: boolean },
) {
  const { rows: labels } = await query<{
    id: string
    label: string
    candidate_snapshot: FrozenCandidateSnapshot
  }>(
    `/* evalCaseLabels */
    SELECT c.id,CASE WHEN ${EVAL_CASE_SOURCE_DELETED_AT_SQL} IS NULL
       THEN left(coalesce(nullif(c.input_snapshot->>'title',''),c.input_snapshot->>'body'),100)
       ELSE '[source deleted]' END AS label,
      CASE WHEN $4::boolean THEN c.candidate_snapshot ELSE '[]'::jsonb END AS candidate_snapshot
    FROM eval_cases c
    ${EVAL_CASE_SOURCE_JOINS_SQL}
    WHERE c.eval_set_id=$1 AND c.id=ANY($2::uuid[]) ORDER BY c.id LIMIT $3`,
    [setId, run.planned_cases.map(c => c.id), run.planned_cases.length, withCandidates],
  )
  return labels
}
