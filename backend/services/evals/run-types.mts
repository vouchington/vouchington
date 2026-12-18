import assert from 'http-assert'

export type PlannedCase = {
  id: string
  priority: 'critical' | 'high' | 'medium' | 'low'
  required: boolean
}

export type ThresholdBounds = { lower: number; upper: number }

export type CandidateThresholdBounds = ThresholdBounds & {
  candidate_id?: string
  threshold_id?: string
}

export type EffectiveBounds = {
  default: ThresholdBounds
  candidates: Record<string, CandidateThresholdBounds>
  by_candidate_id?: Record<string, CandidateThresholdBounds>
}

type Arm = {
  prompt_version_id: string
  provider: 'typesafe' | 'openai' | 'anthropic' | 'gemini'
  model: string
  provider_batch_ids: string[]
  is_production_equivalent: boolean
  effective_bounds?: EffectiveBounds | null
}

export type Attempt = {
  prompt_version_id: string
  eval_case_id: string
  attempt_number: number
  raw_output: unknown
  candidate_scores: Record<string, number>
  grader_detail: unknown
  cost_microunits: number
} & (
  | { passed: boolean; error_kind: null }
  | {
      passed: null
      error_kind: 'provider' | 'invalid_output' | 'grader' | 'spend_cap' | 'timeout' | 'cancelled'
    }
)

export type Run = {
  eval_set_id: string
  is_complete_suite: boolean
  planned_cases: (PlannedCase & { expected_labels: string[] })[]
  attempts_per_arm: number
  status: 'completed' | 'failed' | 'cancelled'
  byo_key_id: string | null
  agent_cost_microunits: number
  judge_cost_microunits: number
  judge_prompt_version_id?: string | null
  judge_provider?: Arm['provider'] | null
  judge_model?: string | null
  arms: Arm[]
}

export type HistoryRow = Omit<
  Run,
  | 'planned_cases'
  | 'agent_cost_microunits'
  | 'judge_cost_microunits'
  | 'judge_prompt_version_id'
  | 'judge_provider'
  | 'judge_model'
> & {
  id: string
  planned_cases: PlannedCase[]
  created_at: Date
  community_id: string | null
  requested_by_id: string | null
  agent_cost_microunits: string
  judge_cost_microunits: string
  judge_prompt_version_id: string | null
  judge_provider: Arm['provider'] | null
  judge_model: string | null
}

export function assertRunPlan(run: Run, attempts: Attempt[]) {
  const roster = new Set(run.planned_cases.map(row => row.id))
  assert(
    roster.size > 0 &&
      roster.size === run.planned_cases.length &&
      attempts.every(a => roster.has(a.eval_case_id)),
    400,
    'Invalid eval roster',
  )
  assert(run.arms.length > 0, 400, 'Missing eval arms')
  for (const arm of run.arms) {
    if (arm.effective_bounds != null) {
      assertValidBounds(arm.effective_bounds.default)
      for (const candidateBounds of Object.values(arm.effective_bounds.candidates)) {
        assertValidBounds(candidateBounds)
      }
      if (arm.effective_bounds.by_candidate_id !== undefined) {
        for (const candidateBounds of Object.values(arm.effective_bounds.by_candidate_id)) {
          assertValidBounds(candidateBounds)
        }
      }
    }
  }
  assert(
    attempts.every(a => a.attempt_number <= run.attempts_per_arm),
    400,
    'Invalid repetition',
  )
  const judgeFields = [
    run.judge_prompt_version_id ?? null,
    run.judge_provider ?? null,
    run.judge_model ?? null,
  ]
  const setCount = judgeFields.filter(value => value !== null).length
  assert(
    setCount === 0 || (setCount === 3 && judgeFields[2]!.trim().length > 0),
    400,
    'Judge metadata must be completely set or omitted',
  )
}

function assertValidBounds({ lower, upper }: ThresholdBounds) {
  assert(
    Number.isFinite(lower) && Number.isFinite(upper) && lower >= 0 && upper <= 1 && lower < upper,
    400,
    'Invalid classifier bounds',
  )
}

export type EvalObservation = Pick<
  Attempt,
  'prompt_version_id' | 'eval_case_id' | 'passed' | 'attempt_number' | 'candidate_scores'
> & {
  is_production_equivalent: boolean
  expected_labels: string[]
  error_kind: Attempt['error_kind']
  grader_detail: unknown
  candidate_snapshot: { key: string; candidateId?: string }[]
}
