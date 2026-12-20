import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import {
  FRIEND_DISPATCH_JOBS,
  FRIEND_DISPATCH_PROVIDERS,
} from '@queues/background/enqueues/find-your-friends-jobs'
import { enqueueDispatchFriendsProvider } from '../enqueues.mts'

export const scheduledJobManifest = defineScheduledJobManifest(
  BACKGROUND_QUEUE_NAME,
  FRIEND_DISPATCH_PROVIDERS.map(provider => ({
    schedulerId: FRIEND_DISPATCH_JOBS[provider].schedulerId,
    repeat: { pattern: '0 3 * * *' },
    template: {
      name: FRIEND_DISPATCH_JOBS[provider].name,
      data: {},
      opts: toSchedulerTemplateOptions(FRIEND_DISPATCH_JOBS[provider].options),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: FRIEND_DISPATCH_JOBS[provider].schedulerId,
        schedule: '0 3 * * *',
        description: `Dispatch "find your friends" ${provider} account syncs`,
        trigger: () => enqueueDispatchFriendsProvider(provider),
      },
      { kind: 'backfill', backfillId: `find-your-friends-dispatch-${provider}` },
    ] as const,
  })),
)
