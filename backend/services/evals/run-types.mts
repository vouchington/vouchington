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
