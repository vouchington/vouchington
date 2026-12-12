import { createBackgroundBulkEnqueue, createBackgroundEnqueue } from '../enqueues.mts'
import { EVAL_RECONCILE_JOB, EVAL_RUN_JOB } from './evals-jobs.mts'

// Each request has its own ID. Terminal removal lets a later sweep poll the same request.
export const enqueueEvalJobs = createBackgroundBulkEnqueue(EVAL_RUN_JOB, (evalJobId: string) => ({
  data: { evalJobId },
  opts: { jobId: `evals.run__${evalJobId}` },
}))

export async function enqueueEvalJob(evalJobId: string): Promise<void> {
  await enqueueEvalJobs([evalJobId])
}

const enqueueReconcile = createBackgroundEnqueue(EVAL_RECONCILE_JOB)

export function enqueueEvalReconciliation() {
  return enqueueReconcile({})
}
