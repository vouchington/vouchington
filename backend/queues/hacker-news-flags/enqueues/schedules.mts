import { ENQUEUE_BASE_DEFAULTS } from '@data-stores/valkey-glide-mq'
import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import { REPAIR_JOB, READMISSION_JOB } from '@queues/background/enqueues/hacker-news-flags-jobs'
import { getHackerNewsFlagsLimit } from '../config.mts'
import { enqueueHackerNewsFlagRepair, enqueueHackerNewsLookupReadmission } from '../enqueues.mts'
export const scheduledJobManifest = defineScheduledJobManifest(BACKGROUND_QUEUE_NAME, [
  {
    schedulerId: 'readmitHackerNewsLookups',
    repeat: () => ({ every: getHackerNewsFlagsLimit('readmission_interval_seconds') * 1000 }),
    template: {
      name: READMISSION_JOB.name,
      data: { kind: 'readmission' },
      opts: toSchedulerTemplateOptions({
        ...READMISSION_JOB.options,
        backoff: ENQUEUE_BASE_DEFAULTS.backoff,
      }),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: 'readmitHackerNewsLookups',
        schedule: 'Dynamic interval',
        description: 'Readmit due Hacker News refreshes in bounded pages',
        trigger: enqueueHackerNewsLookupReadmission,
      },
    ],
  },
  {
    schedulerId: 'repairHackerNewsFlags',
    repeat: () => ({ every: getHackerNewsFlagsLimit('repair_interval_seconds') * 1000 }),
    template: {
      name: REPAIR_JOB.name,
      data: { kind: 'repair' },
      opts: toSchedulerTemplateOptions({
        ...REPAIR_JOB.options,
        backoff: ENQUEUE_BASE_DEFAULTS.backoff,
      }),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: 'repairHackerNewsFlags',
        schedule: 'Dynamic interval',
        description: 'Repair Hacker News filter flags in bounded pages',
        trigger: enqueueHackerNewsFlagRepair,
      },
    ],
  },
])
