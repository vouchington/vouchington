import {
  defineScheduledJobManifest,
  upsertScheduledJobManifest,
} from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import {
  QUEUE_NAME,
  RECONCILE_COMMUNITY_BAN_JOB,
  RECONCILE_COMMUNITY_BAN_OPTIONS,
} from '../config.mts'
import { enqueueCommunityBanReconciliation } from '../enqueues.mts'
import { communityBanReconciliationQueue } from '../queues.mts'

const schedule = '* * * * *'
const schedulerId = 'community-ban-reconciliation'

export const scheduledJobManifest = defineScheduledJobManifest(QUEUE_NAME, [
  {
    schedulerId,
    repeat: { pattern: schedule },
    template: {
      name: RECONCILE_COMMUNITY_BAN_JOB,
      data: {},
      opts: toSchedulerTemplateOptions(RECONCILE_COMMUNITY_BAN_OPTIONS),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: schedulerId,
        schedule,
        description: 'Reconcile memberships from committed community ban and admission events',
        trigger: () => enqueueCommunityBanReconciliation({}),
      },
    ],
  },
])

export async function upsertSchedules(): Promise<void> {
  await upsertScheduledJobManifest(communityBanReconciliationQueue, scheduledJobManifest)
}
