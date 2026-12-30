type EvalRunStatus = 'completed' | 'failed' | 'cancelled'
type EvalPriority = 'critical' | 'high' | 'medium' | 'low'
/** Scoring holds a required case to its own target, whatever its priority. */
export type EvalScoredPriority = EvalPriority | 'required'
type EvalVerdict = 'met' | 'missed' | 'undecided'
export type Page<T> = {
  results: T[]
  page_info: { has_next_page: boolean; start_cursor: string | null; end_cursor: string | null }
}
export type Suite = {
  id: string
  classifier: string
  grader_kind: 'classifier' | 'topics' | 'story_choice' | 'story_post'
  created_at: string
  prompt_id: string | null
  versions_next_cursor: string | null
  active_provider: string | null
  active_platform_eligible: boolean
  versions: { id: string; created_at: string; provider: string; platform_eligible: boolean }[]
  precision_floor: number
  can_calibrate: boolean
  has_cases: boolean
  /** The cases a run would include. */
  case_count: number
  /** Saved cases a run leaves out. */
  skipped_case_count: number
  active_model: string | null
  active_prompt_created_at: string | null
  last_status: EvalRunStatus | null
  personal_allowed: boolean
}
export type Workspace = Page<Suite> & {
  can_write: boolean
  administrator: boolean
  enabled: boolean
  slot: boolean
  quota: boolean
  keys: { id: string; provider: string; last_four: string }[]
}
export type Example = {
  pilot_available: boolean
  /** Why a run leaves the case out; null when it runs. */
  skip_reason: 'source_deleted' | 'rule_action_changed' | null
  id: string
  priority: EvalPriority
  required: boolean
  input_snapshot: { title: string; body: string }
  expected_labels: string[]
  /** The choices saved with the case. `expected_labels` holds keys into this list. */
  candidate_snapshot: { key: string; title: string; body: string }[]
}
export type HistoryItem = {
  id: string
  created_at: string
  judge_model?: string | null
  verdict: EvalVerdict
  attempts_per_arm: number
  status: EvalRunStatus
  arms: { prompt_version_id: string; model: string; is_production_equivalent: boolean }[]
}
type Interval = { low: number; high: number }
type Rate = { attempts: number; passes: number; rate: number; credible95: Interval }
type CaseResult = {
  id: string
  priority: EvalScoredPriority
  verdict: EvalVerdict | null
  passes: number
  attempts: number
  outcomeDependent: boolean
  measurement: { rate: number; confidence95: Interval } | null
}
export type Detail = {
  failures: string[]
  labels: Record<string, string>
  /** `name` is the stored topic name. Typed candidates have no `topic_type`. */
  topicNames: Record<string, { name: string; topic_type?: string }>
  versions: Record<string, string>
  score: {
    pilot: boolean
    verdict: EvalVerdict
    targets: { priority: EvalScoredPriority; met: number; total: number }[]
    gap: { cases: number; difference: number; credible95: Interval } | null
    arms: {
      promptVersionId: string
      rates: { plain: Rate; weighted: Rate } | null
      topics?: { topic: string; precision: number | null; recall: number | null }[]
      rubric?: { rule: string; source: string; passed: number; total: number; critical: boolean }[]
      cases: CaseResult[]
    }[]
  }
}
export type Point = {
  threshold: number
  precision: number
  recall: number
  predicted: number
  correct: number
  relevant: number
}
export type Curve = {
  lower: Point[]
  upper: Point[]
  precisionFloor: number
  suggestion: { lower: number; upper: number | null } | null
  reason: string | null
}
