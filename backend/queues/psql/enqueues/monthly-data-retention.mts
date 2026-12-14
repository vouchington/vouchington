import type { JobOptions } from 'glide-mq'
import type { ScheduledJobManifest } from '@modules/scheduled-job-manifest'
import {
  DATA_RETENTION_JOB_NAME,
  MONTHLY_DATA_RETENTION_CRON,
  MONTHLY_DATA_RETENTION_SCHEDULER_ID,
} from '../config.mts'
import { enqueueDataRetentionCleanup } from '../enqueues.mts'
import type { PsqlJobPayloads } from '../types.mts'

export function monthlyDataRetentionSchedule(
  opts: () => JobOptions,
): ScheduledJobManifest['jobs'][number] {
  return {
    schedulerId: MONTHLY_DATA_RETENTION_SCHEDULER_ID,
    repeat: { pattern: MONTHLY_DATA_RETENTION_CRON },
    template: {
      name: DATA_RETENTION_JOB_NAME,
      data: { cadence: 'monthly' } satisfies PsqlJobPayloads[typeof DATA_RETENTION_JOB_NAME],
      opts,
    },
    environment: 'deployed',
    operatorSurfaces: [
      {
        kind: 'scheduled-jobs',
        id: MONTHLY_DATA_RETENTION_SCHEDULER_ID,
        schedule: MONTHLY_DATA_RETENTION_CRON,
        description:
          'Retire multi-year payment ledgers, Stripe events, and long-window histories (monthly)',
        trigger: () => enqueueDataRetentionCleanup({ cadence: 'monthly' }),
      },
    ],
  }
}
