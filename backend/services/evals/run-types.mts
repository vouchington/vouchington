import assert from 'http-assert'
import type { EvalCase } from './cases.mts'

export type PlannedCase = Pick<EvalCase, 'id' | 'priority' | 'required'>

type Arm = {
  prompt_version_id: string
  provider: 'typesafe' | 'openai' | 'anthropic' | 'gemini'
  model: string
  provider_batch_ids: string[]
  is_production_equivalent: boolean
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
  planned_cases: PlannedCase[]
  attempts_per_arm: number
  status: 'completed' | 'failed' | 'cancelled'
  byo_key_id: string | null
  agent_cost_microunits: number
  judge_cost_microunits: number
  arms: Arm[]
}

export type HistoryRow = Omit<Run, 'agent_cost_microunits' | 'judge_cost_microunits'> & {
  id: string
  created_at: Date
  community_id: string | null
  requested_by_id: string | null
  agent_cost_microunits: string
  judge_cost_microunits: string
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
  assert(
    attempts.every(a => a.attempt_number <= run.attempts_per_arm),
    400,
    'Invalid repetition',
  )
}
