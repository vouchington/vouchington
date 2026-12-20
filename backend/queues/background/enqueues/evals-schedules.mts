import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '../config.mts'
import {
  EVAL_RETENTION_JOB,
  EVAL_REPAIR_JOB,
  EVAL_EXPIRY_JOB,
  EVAL_RECONCILE_JOB,
} from './evals-jobs.mts'
import {
  enqueueEvalRetention,
  enqueueEvalRepair,
  enqueueEvalExpiry,
  enqueueEvalReconciliation,
} from './evals.mts'

const retentionSchedule = '*/15 * * * *'
const retentionId = 'evals-retire-runs'
const repairSchedule = '11 * * * *'
const repairId = 'evals-repair-sources'
const expirySchedule = '17 3 * * *'
const expiryId = 'evals-expire-cases'
const schedule = '* * * * *'
const schedulerId = 'evals-reconcile'

export const scheduledJobManifest = defineScheduledJobManifest(BACKGROUND_QUEUE_NAME, [
  {
    schedulerId,
    repeat: { pattern: schedule },
    template: {
      name: EVAL_RECONCILE_JOB.name,
      data: {},
      opts: toSchedulerTemplateOptions(EVAL_RECONCILE_JOB.options),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: schedulerId,
        schedule,
        description: 'Recover pending eval runs and poll due provider batches',
        trigger: enqueueEvalReconciliation,
      },
    ],
  },
  {
    schedulerId: expiryId,
    repeat: { pattern: expirySchedule },
    template: {
      name: EVAL_EXPIRY_JOB.name,
      data: {},
      opts: toSchedulerTemplateOptions(EVAL_EXPIRY_JOB.options),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: expiryId,
        schedule: expirySchedule,
        description: 'Remove frozen eval cases 90 days after source deletion',
        trigger: enqueueEvalExpiry,
      },
    ],
  },
  {
    schedulerId: repairId,
    repeat: { pattern: repairSchedule },
    template: {
      name: EVAL_REPAIR_JOB.name,
      data: {},
      opts: toSchedulerTemplateOptions(EVAL_REPAIR_JOB.options),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: repairId,
        schedule: repairSchedule,
        description: 'Repair missed eval source deletions one page at a time',
        trigger: enqueueEvalRepair,
      },
    ],
  },
  {
    schedulerId: retentionId,
    repeat: { pattern: retentionSchedule },
    template: {
      name: EVAL_RETENTION_JOB.name,
      data: {},
      opts: toSchedulerTemplateOptions(EVAL_RETENTION_JOB.options),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: retentionId,
        schedule: retentionSchedule,
        description: 'Retire excess eval history and resume incomplete deletions',
        trigger: enqueueEvalRetention,
      },
    ],
  },
])
