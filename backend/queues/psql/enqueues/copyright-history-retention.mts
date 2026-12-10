import type { JobOptions } from 'glide-mq'
import type { ScheduledJobManifest } from '@modules/scheduled-job-manifest'
import { DATA_RETENTION_JOB_NAME } from '../config.mts'
import { enqueueDataRetentionCleanup } from '../enqueues.mts'
import type { CopyrightHistoryFamily } from '../types.mts'

const COPYRIGHT_HISTORY_CRON = '17 4 1 * *'
const copyrightHistorySchedules = [
  [
    'repeatReviews',
    'copyright-repeat-review-retention',
    'Retire expired standalone repeat-infringer reviews',
  ],
  [
    'deliveryReplay',
    'copyright-delivery-replay-retention',
    'Retire expired standalone copyright delivery replay history',
  ],
] as const satisfies readonly (readonly [CopyrightHistoryFamily, string, string])[]

export function copyrightHistoryRetentionSchedules(
  opts: () => JobOptions,
): ScheduledJobManifest['jobs'] {
  return copyrightHistorySchedules.map(([copyrightHistoryFamily, schedulerId, description]) => ({
    schedulerId,
    repeat: { pattern: COPYRIGHT_HISTORY_CRON },
    template: {
      name: DATA_RETENTION_JOB_NAME,
      data: { copyrightHistoryFamily },
      opts,
    },
    environment: 'deployed' as const,
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs' as const,
        id: schedulerId,
        schedule: COPYRIGHT_HISTORY_CRON,
        description,
        trigger: () => enqueueDataRetentionCleanup({ copyrightHistoryFamily }),
      },
    ],
  }))
}
