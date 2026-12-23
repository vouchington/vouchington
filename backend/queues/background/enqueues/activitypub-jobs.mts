import { PRIORITY_TASK } from '../config.mts'
import { defineBackgroundJob } from './define-job.mts'
import {
  ACTIVITYPUB_DOMAIN as DOMAIN,
  type ActivityPubInboxDeliveryJob,
  type DeliverActivityData,
} from './activitypub-domain.mts'

const DELIVERY = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 2000, jitter: 0.5 },
  removeOnComplete: 100,
  removeOnFail: 100,
} as const
export const ACTIVITYPUB_INBOX_JOB_POLICY = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 5000, jitter: 0.5 },
  removeOnComplete: 100,
  removeOnFail: 100,
} as const
const OUTBOUND_ORDERING = { key: 'activitypub:outbound' } as const
const INBOUND_ORDERING = { key: 'activitypub:inbound' } as const

export const ACTIVITYPUB_DELIVER_ACTIVITY_JOB = defineBackgroundJob<DeliverActivityData>(DOMAIN, {
  name: 'deliverActivity',
  priority: PRIORITY_TASK,
  ordering: OUTBOUND_ORDERING,
  ...DELIVERY,
})
export const ACTIVITYPUB_PROCESS_DELIVERY_JOB = defineBackgroundJob<ActivityPubInboxDeliveryJob>(
  DOMAIN,
  {
    name: 'processDelivery',
    priority: PRIORITY_TASK,
    ordering: INBOUND_ORDERING,
    sensitive: true,
    // Sensitive envelope jobs are removed after completion or terminal failure.
    ...ACTIVITYPUB_INBOX_JOB_POLICY,
  },
)
export const ACTIVITYPUB_JOBS = [
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_PROCESS_DELIVERY_JOB,
] as const
