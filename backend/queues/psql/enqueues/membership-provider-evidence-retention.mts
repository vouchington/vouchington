import { createEnqueueFunction } from '@data-stores/valkey-glide-mq'
import type { ScheduledJobManifest } from '@modules/scheduled-job-manifest'
import {
  DATA_RETENTION_ORDERING,
  PRIORITY_DEFAULT,
  PSQL_RETRY_OPTIONS,
  QUEUE_NAME,
} from '../config.mts'
import { psql } from '../queues.mts'
import type { MembershipProviderEvidenceRetentionData } from '../types.mts'

const schedules = [
  [
    'cleanupRejectedMembershipProviderEvidence',
    '15 4 * * *',
    'Retire expired rejected membership provider evidence (daily)',
  ],
  [
    'cleanupVerifiedMembershipProviderEvidence',
    '45 4 1 * *',
    'Retire expired verified membership provider evidence (monthly)',
  ],
] as const

export function membershipProviderEvidenceRetentionSchedules(): ScheduledJobManifest['jobs'] {
  return schedules.map(([name, schedule, description]) => {
    const opts = {
      ...PSQL_RETRY_OPTIONS,
      priority: PRIORITY_DEFAULT,
      ordering: DATA_RETENTION_ORDERING,
      removeOnComplete: 100,
      removeOnFail: 100,
    }
    const enqueue = createEnqueueFunction<MembershipProviderEvidenceRetentionData, typeof name>({
      queue: psql,
      queueName: QUEUE_NAME,
      jobName: name,
    })
    return {
      schedulerId: name,
      repeat: { pattern: schedule },
      template: { name, data: {}, opts },
      environment: 'deployed',
      operatorSurfaces: [
        {
          kind: 'scheduled-jobs',
          id: name,
          schedule,
          description,
          trigger: () => enqueue({}, opts),
        },
      ],
    }
  })
}
