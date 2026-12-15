export const QUEUE_NAME = 'eval-retention'
export const RETIRE_EVAL_RUNS_JOB = 'retireEvalRuns'
export const RETIRE_EVAL_RUNS_OPTIONS = {
  priority: 0,
  attempts: 1,
  removeOnComplete: true,
  removeOnFail: true,
}

export interface EvalRetentionData {
  after?: string
  before?: string
  madeProgress?: true
}
