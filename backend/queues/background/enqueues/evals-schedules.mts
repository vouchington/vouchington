import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '../config.mts'
import { EVAL_RECONCILE_JOB } from './evals-jobs.mts'
import { enqueueEvalReconciliation } from './evals.mts'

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
])
