import { withRunLabels } from './run-labels.mts'
import { beginTransaction } from '@data-stores/psql'
import assert from 'http-assert'
import { authorizeEvalSet, type EvalActor } from './authorization.mts'
import { evalThresholds } from './thresholds.mts'

type Observation = Parameters<typeof evalThresholds>[2][number] & { expected_label_count: number }

export async function readRevisionPilot(
  actor: EvalActor,
  communityId: string,
  setId: string,
  pilotId: string,
) {
  const set = await authorizeEvalSet(actor, setId)
  assert(
    set.community_id === communityId && set.grader_kind === 'classifier',
    404,
    'Eval set unavailable',
  )
  // Publication replaces the job atomically. A pilot has one arm and one case with one attempt.
  await using query = await beginTransaction({ isolationLevel: 'repeatable read' })
  const { rows } = await query<{ run_id: string; status: string; observation: Observation | null }>(
    `/* readRevisionPilot */
 WITH pilot AS (
   SELECT NULL::uuid AS run_id, CASE WHEN j.revision=0 THEN 'queued' ELSE 'running' END AS status
   FROM eval_jobs j WHERE j.id=$1 AND j.eval_set_id=$2 AND j.is_pilot
     AND j.byo_key_id IS NULL
   UNION ALL
   SELECT r.id,r.status::text FROM eval_runs r
   WHERE r.job_id=$1 AND r.eval_set_id=$2 AND r.community_id=$3
     AND r.retirement_started_at IS NULL
     AND r.attempts_per_arm=1 AND r.byo_key_id IS NULL
 )
 SELECT pilot.run_id, pilot.status, CASE WHEN c.id IS NOT NULL THEN jsonb_build_object(
   'prompt_version_id',arm.prompt_version_id,'is_production_equivalent',arm.is_production_equivalent,
   'eval_case_id',c.id,'passed',a.has_passed,'candidate_scores',a.candidate_scores,
   'expected_label_count',a.expected_label_count) END AS observation
 FROM pilot
 LEFT JOIN eval_run_arms arm ON arm.eval_run_id=pilot.run_id AND arm.eval_set_id=$2
 LEFT JOIN eval_attempts a ON a.eval_run_arm_id=arm.id AND a.eval_set_id=$2
 LEFT JOIN eval_cases c ON c.id=a.eval_case_id AND c.eval_set_id=$2 AND c.is_revision_case
 LIMIT 1`,
    [pilotId, setId, communityId],
  )
  const pilot = rows[0]
  assert(pilot, 404, 'Pilot unavailable')
  const { status, observation } = pilot
  if (!observation) return { status, revisions: [] }
  const cases = (await withRunLabels(pilot.run_id, [observation], { query })).map(row => ({
    id: row.eval_case_id,
    expected_labels: row.expected_labels,
  }))
  await query.commit()
  const revisions = Object.entries(observation.candidate_scores).map(([key, score]) => ({
    revision_id: key,
    score,
    curve: evalThresholds(
      observation.prompt_version_id,
      cases,
      [{ ...observation, candidate_scores: { [key]: score } }],
      set.precision_floor,
      { candidateKey: key },
    ),
  }))
  return { status, revisions }
}
