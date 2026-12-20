import { pagedDispatchJobOptions } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import { PRIORITY_DISPATCH, PRIORITY_TASK } from '../config.mts'
import { defineBackgroundDomain, defineBackgroundJob } from './define-job.mts'

export const EVALS_DOMAIN = defineBackgroundDomain({
  domain: 'evals',
  // Retention contributes its former worker slot. Interactive evals still share the pool.
  workerConcurrency: 1,
  deferral: 'job',
})

export const EVAL_RUN_JOB = defineBackgroundJob<{ evalJobId: string }>(EVALS_DOMAIN, {
  name: 'run',
  priority: PRIORITY_TASK,
  attempts: 1,
  backoff: { type: 'exponential', delay: 5_000, jitter: 0.5 },
  removeOnComplete: true,
  removeOnFail: true,
})

export const EVAL_RECONCILE_JOB = defineBackgroundJob(EVALS_DOMAIN, {
  name: 'reconcile',
  priority: PRIORITY_DISPATCH,
  ordering: { key: 'evals:dispatcher' },
  ...pagedDispatchJobOptions('evals'),
  removeOnComplete: true,
  removeOnFail: true,
})

export const EVAL_EXPIRY_JOB = defineBackgroundJob(EVALS_DOMAIN, {
  name: 'expireCases',
  priority: PRIORITY_DISPATCH,
  ordering: { key: 'evals:expiry' },
  attempts: 1,
  removeOnComplete: true,
  removeOnFail: true,
})

export const EVAL_REPAIR_JOB = defineBackgroundJob(EVALS_DOMAIN, {
  name: 'repairSources',
  priority: PRIORITY_DISPATCH,
  ordering: { key: 'evals:repair' },
  attempts: 1,
  removeOnComplete: true,
  removeOnFail: true,
})

export interface EvalRetentionData {
  after?: string
  before?: string
  madeProgress?: true
}

export const EVAL_RETENTION_JOB = defineBackgroundJob<EvalRetentionData>(EVALS_DOMAIN, {
  name: 'retireEvalRuns',
  priority: PRIORITY_DISPATCH,
  ordering: { key: 'evals:retention' },
  attempts: 1,
  removeOnComplete: true,
  removeOnFail: true,
})

export const EVALS_JOBS = [
  EVAL_RUN_JOB,
  EVAL_RECONCILE_JOB,
  EVAL_EXPIRY_JOB,
  EVAL_REPAIR_JOB,
  EVAL_RETENTION_JOB,
] as const
