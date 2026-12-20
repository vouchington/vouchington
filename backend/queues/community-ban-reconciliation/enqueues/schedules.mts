import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import { COMMUNITY_BAN_SWEEP_JOB } from '@queues/background/enqueues/community-ban-reconciliation-jobs'
import {
  COMMUNITY_BAN_SCHEDULE as schedule,
  COMMUNITY_BAN_SCHEDULER_ID as schedulerId,
} from '../config.mts'
import { enqueueCommunityBanSweep } from '../enqueues.mts'

export const scheduledJobManifest = defineScheduledJobManifest(BACKGROUND_QUEUE_NAME, [
  {
    schedulerId,
    repeat: { pattern: schedule },
    template: {
      name: COMMUNITY_BAN_SWEEP_JOB.name,
      data: {},
      opts: toSchedulerTemplateOptions(COMMUNITY_BAN_SWEEP_JOB.options),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: schedulerId,
        schedule,
        description: 'Reconcile memberships from committed community ban and admission events',
        trigger: () => enqueueCommunityBanSweep({}),
      },
    ],
  },
])
