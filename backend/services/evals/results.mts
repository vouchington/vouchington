import { write } from '@data-stores/psql'
import assert from 'http-assert'
import { readEvalHistory } from './history.mts'
import { scoreEvalRun } from './scoring.mts'
import { evalThresholds } from './thresholds.mts'
import type { Attempt } from './run-types.mts'

type Observation = Pick<
  Attempt,
  'prompt_version_id' | 'eval_case_id' | 'passed' | 'attempt_number' | 'candidate_scores'
> & {
  is_production_equivalent: boolean
  expected_labels: string[]
}

async function observations(actor: string, setId: string, runId: string, promptId?: string) {
  const {
    scope,
    page: {
      results: [run],
    },
  } = await readEvalHistory(actor, setId, { runId, limit: 1 })
  assert(run, 404, 'Eval run unavailable')
  if (promptId)
    assert(
      run.arms.some(a => a.prompt_version_id === promptId),
      404,
      'Unknown eval arm',
    )
  // The immutable roster bounds the read even when admission limits have since changed.
  const { rows } = await write<Observation>(
    `/* evalObservations */
 SELECT arm.prompt_version_id, arm.is_production_equivalent, a.eval_case_id,
 a.has_passed AS passed,a.attempt_number,
 CASE WHEN $3::uuid IS NOT NULL THEN a.candidate_scores ELSE '{}'::jsonb END AS candidate_scores,
 c.expected_labels
 FROM eval_run_arms arm JOIN eval_attempts a ON a.eval_run_arm_id=arm.id
 JOIN eval_cases c ON c.eval_set_id=a.eval_set_id AND c.id=a.eval_case_id
 WHERE arm.eval_set_id=$1 AND arm.eval_run_id=$2 AND ($3::uuid IS NULL OR arm.prompt_version_id=$3)
 ORDER BY arm.id,a.eval_case_id,a.attempt_number LIMIT $4`,
    [
      setId,
      run.id,
      promptId ?? null,
      run.planned_cases.length * run.attempts_per_arm * (promptId ? 1 : run.arms.length),
    ],
  )
  return { scope, run, rows }
}

export async function evalRunDetail(actor: string, setId: string, runId: string) {
  const { run, rows } = await observations(actor, setId, runId)
  return {
    status: run.status,
    score: await scoreEvalRun(
      run,
      run.arms.map(a => a.prompt_version_id),
      run.planned_cases,
      rows,
    ),
  }
}

export async function evalRunThresholds(
  actor: string,
  setId: string,
  runId: string,
  promptId: string,
) {
  const { scope, rows } = await observations(actor, setId, runId, promptId)
  return {
    scope,
    curve: evalThresholds(
      promptId,
      rows.map(row => ({ id: row.eval_case_id, expected_labels: row.expected_labels })),
      rows,
      scope.precision_floor,
    ),
  }
}
