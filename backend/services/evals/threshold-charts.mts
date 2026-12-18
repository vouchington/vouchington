import { beginTransaction } from '@data-stores/psql'
import { withRunLabels } from './run-labels.mts'
import assert from 'http-assert'
import { authorizeEvalSet, type EvalActor } from './authorization.mts'
import type { Attempt, EffectiveBounds } from './run-types.mts'
import { evalThresholds, incompleteThresholdSample } from './thresholds.mts'

export type FrozenRunCandidate = {
  key: string
  candidateId?: string
}

type ThresholdArmRow = {
  run_id: string
  attempts_per_arm: number
  case_count: number
  arm_id: string
  prompt_version_id: string
  is_production_equivalent: boolean
  effective_bounds: EffectiveBounds | null
}

type ThresholdObservationRow = Pick<
  Attempt,
  'prompt_version_id' | 'eval_case_id' | 'passed' | 'candidate_scores'
> & {
  is_production_equivalent: boolean
  expected_label_count: number
  candidate_snapshot: FrozenRunCandidate[]
}

/** Load stored run attempts and compute precision/recall threshold curves for one evaluated arm. */
export async function loadRunThresholdChart(
  actor: EvalActor,
  input: {
    evalSetId: string
    runId: string
    promptVersionId: string
    candidateKey?: string
  },
) {
  const set = await authorizeEvalSet(actor, input.evalSetId)
  assert(
    set.grader_kind === 'classifier',
    400,
    'Threshold calibration requires a classifier eval set',
  )

  // Take both reads from the same snapshot while retirement drains hidden runs.
  await using query = await beginTransaction({ isolationLevel: 'repeatable read' })
  const { rows: arms } = await query<ThresholdArmRow>(
    `/* evalRunThresholdArm */
     SELECT r.id AS run_id, r.attempts_per_arm, jsonb_array_length(r.planned_cases) AS case_count,
       arm.id AS arm_id, arm.prompt_version_id, arm.is_production_equivalent, arm.effective_bounds
     FROM eval_runs r
     JOIN eval_run_arms arm ON arm.eval_run_id = r.id AND arm.eval_set_id = r.eval_set_id
     WHERE r.eval_set_id = $1 AND r.id = $2 AND arm.prompt_version_id = $3
       AND r.retirement_started_at IS NULL
     LIMIT 1`,
    [input.evalSetId, input.runId, input.promptVersionId],
  )
  const arm = arms[0]
  assert(arm, 404, 'Eval run arm unavailable')

  const limit = Math.max(1, arm.case_count * arm.attempts_per_arm)
  const { rows } = await query<ThresholdObservationRow>(
    `/* evalRunThresholdObservations */
     SELECT $3::uuid AS prompt_version_id, $4::boolean AS is_production_equivalent,
       a.eval_case_id, a.has_passed AS passed, a.candidate_scores, a.expected_label_count,
       c.candidate_snapshot
     FROM eval_attempts a
     JOIN eval_cases c ON c.eval_set_id = a.eval_set_id AND c.id = a.eval_case_id
     WHERE a.eval_run_arm_id = $1 AND a.eval_set_id = $2
     ORDER BY a.eval_case_id, a.attempt_number
     LIMIT $5`,
    [arm.arm_id, input.evalSetId, arm.prompt_version_id, arm.is_production_equivalent, limit],
  )

  const observationsWithLabels = await withRunLabels(arm.run_id, rows, { query })
  await query.commit()

  const casesById = new Map<string, string[]>()
  const frozenByToken = new Map<string, FrozenRunCandidate>()
  for (const row of observationsWithLabels) {
    if (!casesById.has(row.eval_case_id)) {
      casesById.set(row.eval_case_id, row.expected_labels)
      for (const candidate of row.candidate_snapshot) {
        const token = `${candidate.key}\0${candidate.candidateId ?? ''}`
        if (!frozenByToken.has(token)) {
          frozenByToken.set(token, {
            key: candidate.key,
            ...(candidate.candidateId !== undefined ? { candidateId: candidate.candidateId } : {}),
          })
        }
      }
    }
  }
  const cases = Array.from(casesById, ([id, expected_labels]) => ({ id, expected_labels }))
  const chart =
    incompleteThresholdSample(arm.case_count, rows, set.precision_floor) ??
    evalThresholds(
      input.promptVersionId,
      cases,
      rows,
      set.precision_floor,
      input.candidateKey !== undefined ? { candidateKey: input.candidateKey } : undefined,
    )

  return {
    set,
    runId: arm.run_id,
    promptVersionId: arm.prompt_version_id,
    effectiveBounds: arm.effective_bounds,
    isProductionEquivalent: arm.is_production_equivalent,
    frozenCandidates: [...frozenByToken.values()],
    ...chart,
  }
}
