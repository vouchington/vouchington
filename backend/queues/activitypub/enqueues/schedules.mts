import { defineScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { toSchedulerTemplateOptions } from '@vouchington/worker-runtime/schedule-manifest'
import { BACKGROUND_QUEUE_NAME } from '@queues/background/config'
import { ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB } from '@queues/background/enqueues/activitypub-jobs'
import { enqueueRecoverDistributions } from './publishing.mts'

const RECOVERY_INTERVAL_MS = 3_600_000

const SOURCES = {
  posts: 'Resume sending posts, edits and deletions to ActivityPub servers',
  departures: 'Tell ActivityPub servers again about members who left',
} as const

export const scheduledJobManifest = defineScheduledJobManifest(
  BACKGROUND_QUEUE_NAME,
  (['posts', 'departures'] as const).map(source => ({
    schedulerId: `activitypub-${source}-recovery`,
    repeat: { every: RECOVERY_INTERVAL_MS },
    template: {
      name: ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB.name,
      data: { source },
      opts: toSchedulerTemplateOptions({ ...ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB.options }),
    },
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs' as const,
        id: `activitypub-${source}-recovery`,
        schedule: 'every 1h',
        description: SOURCES[source],
        trigger: () => enqueueRecoverDistributions({ source }),
      },
    ] as const,
  })),
)
