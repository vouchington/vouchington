import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '../config.mts'
import { EVAL_EXPIRY_JOB, EVAL_RECONCILE_JOB } from './evals-jobs.mts'
import { enqueueEvalExpiry, enqueueEvalReconciliation } from './evals.mts'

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
])
