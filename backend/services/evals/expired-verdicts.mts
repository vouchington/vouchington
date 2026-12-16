import { write } from '@data-stores/psql'
import type { HistoryRow, Attempt } from './run-types.mts'

type Grade = Pick<Attempt, 'prompt_version_id' | 'eval_case_id' | 'attempt_number' | 'passed'>

// Case expiry deletes the entire attempt, including possible quotations. Preserve only
// the pass, fail and error outcomes needed for the original score, never calibration inputs.
export async function restoreExpiredVerdicts(
  run: HistoryRow,
  labels: { id: string }[],
  observations: Grade[],
) {
  if (labels.length === run.planned_cases.length) return observations
  const live = new Set(labels.map(row => row.id))
  const positions = run.planned_cases.flatMap((row, i) => (live.has(row.id) ? [] : [i + 1]))
  const { rows } = await write<Omit<Grade, 'eval_case_id'> & { case_position: number }>(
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
