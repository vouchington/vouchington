export type EvalJudgeConfig = {
  prompt_version_id: string
  provider: 'anthropic' | 'openai' | 'gemini'
  model: string
}

export type EvalJudgeVote =
  | {
      vote: number
      passed: boolean
      checks: Record<string, { pass: boolean; reason: string }>
    }
  | {
      vote: number
      passed: null
      error_kind: 'provider' | 'invalid_output' | 'timeout' | 'spend_cap'
      detail?: Record<string, unknown>
    }

export type PendingJudgeAttempt = {
  prompt_version_id: string
  eval_case_id: string
  attempt_number: number
  raw_output: { title: string; ai_summary_markdown: string }
  cost_microunits: number
  unpriced: boolean
  deterministic: Record<string, unknown>
  judgeCostMicrounits: number
  judgeUnpriced: boolean
  votes: EvalJudgeVote[]
}
