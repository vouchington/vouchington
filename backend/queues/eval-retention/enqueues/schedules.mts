import { createEnqueueFunction } from '@data-stores/valkey-glide-mq'
import {
  defineScheduledJobManifest,
  upsertScheduledJobManifest,
} from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import {
  QUEUE_NAME,
  RETIRE_EVAL_RUNS_JOB,
  RETIRE_EVAL_RUNS_OPTIONS,
  type EvalRetentionData,
} from '../config.mts'
import { evalRetentionQueue } from '../queues.mts'

const schedule = '*/15 * * * *'
const schedulerId = 'evals-retire-runs'
const enqueue = createEnqueueFunction<EvalRetentionData, typeof RETIRE_EVAL_RUNS_JOB>({
  queue: evalRetentionQueue,
  queueName: QUEUE_NAME,
  jobName: RETIRE_EVAL_RUNS_JOB,
  defaults: RETIRE_EVAL_RUNS_OPTIONS,
})

export const scheduledJobManifest = defineScheduledJobManifest(QUEUE_NAME, [
  {
    schedulerId,
    repeat: { pattern: schedule },
    template: {
      name: RETIRE_EVAL_RUNS_JOB,
      data: {},
      opts: toSchedulerTemplateOptions(RETIRE_EVAL_RUNS_OPTIONS),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: schedulerId,
        schedule,
        description: 'Retire excess eval history and resume incomplete deletions',
        trigger: () => enqueue({}),
      },
    ],
  },
])

export async function upsertSchedules(): Promise<void> {
  await upsertScheduledJobManifest(evalRetentionQueue, scheduledJobManifest)
}
