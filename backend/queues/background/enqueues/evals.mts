import { createBackgroundBulkEnqueue, createBackgroundEnqueue } from '../enqueues.mts'
import {
  EVAL_REPAIR_JOB,
  EVAL_RETENTION_JOB,
  EVAL_EXPIRY_JOB,
  EVAL_RECONCILE_JOB,
  EVAL_RUN_JOB,
} from './evals-jobs.mts'

// Each request has its own ID. Terminal removal lets a later sweep poll the same request.
export const enqueueEvalJobs = createBackgroundBulkEnqueue(EVAL_RUN_JOB, (evalJobId: string) => ({
  data: { evalJobId },
  opts: { jobId: `evals.run__${evalJobId}` },
}))

export async function enqueueEvalJob(evalJobId: string): Promise<void> {
  await enqueueEvalJobs([evalJobId])
}

const enqueueRun = createBackgroundEnqueue(EVAL_RUN_JOB)

// The current delivery still owns the admission ID until its handler returns.
export function enqueueEvalContinuation(evalJobId: string, revision: number) {
  return enqueueRun({ evalJobId }, { jobId: `evals.run__${evalJobId}__${revision}` })
}

const enqueueReconcile = createBackgroundEnqueue(EVAL_RECONCILE_JOB)

export function enqueueEvalReconciliation() {
  return enqueueReconcile({})
}

const enqueueExpiry = createBackgroundEnqueue(EVAL_EXPIRY_JOB)

export function enqueueEvalExpiry() {
  return enqueueExpiry({})
}

const enqueueRepair = createBackgroundEnqueue(EVAL_REPAIR_JOB)

export function enqueueEvalRepair() {
  return enqueueRepair({})
}

const enqueueRetention = createBackgroundEnqueue(EVAL_RETENTION_JOB)

export function enqueueEvalRetention() {
  return enqueueRetention({})
}
