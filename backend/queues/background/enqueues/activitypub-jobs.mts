import { pagedDispatchJobOptions } from '@data-stores/valkey-glide-mq/paged-dispatcher'
import { PRIORITY_DISPATCH, PRIORITY_TASK } from '../config.mts'
import { defineBackgroundJob } from './define-job.mts'
import {
  ACTIVITYPUB_DOMAIN as DOMAIN,
  type ActivityPubInboxDeliveryJob,
  type DeliverActivityData,
  type DistributeActivityData,
  type RecoverDistributionsData,
  type SyncPostData,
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
const RETRY_ORDERING = { key: 'activitypub:retry' } as const
const HELD_ORDERING = { key: 'activitypub:held' } as const
const PUBLISHING_ORDERING = { key: 'activitypub:publishing' } as const
const INBOUND_ORDERING = { key: 'activitypub:inbound' } as const

export const ACTIVITYPUB_DELIVER_ACTIVITY_JOB = defineBackgroundJob<DeliverActivityData>(DOMAIN, {
  name: 'deliverActivity',
  priority: PRIORITY_TASK,
  ordering: OUTBOUND_ORDERING,
  ...DELIVERY,
})
// Doubling from a minute, the last try comes about 17 hours after the first, so a server that is down
// for a few hours still hears about a deletion.
export const ACTIVITYPUB_RETRY_DELIVERY_JOB = defineBackgroundJob<DeliverActivityData>(DOMAIN, {
  name: 'retryDelivery',
  priority: PRIORITY_TASK,
  ordering: RETRY_ORDERING,
  ...DELIVERY,
  attempts: 11,
  backoff: { type: 'exponential', delay: 60_000, jitter: 0.5 },
})
export const ACTIVITYPUB_HELD_DELIVERY_JOB = defineBackgroundJob<
  Extract<DeliverActivityData, { postId: string }>
>(DOMAIN, {
  name: 'heldDelivery',
  priority: PRIORITY_TASK,
  ordering: HELD_ORDERING,
  ...DELIVERY,
})
export const ACTIVITYPUB_SYNC_POST_JOB = defineBackgroundJob<SyncPostData>(DOMAIN, {
  name: 'syncPost',
  priority: PRIORITY_TASK,
  ordering: PUBLISHING_ORDERING,
  ...DELIVERY,
})
export const ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB = defineBackgroundJob<DistributeActivityData>(
  DOMAIN,
  {
    name: 'distributeActivity',
    priority: PRIORITY_DISPATCH,
    ordering: PUBLISHING_ORDERING,
    ...DELIVERY,
    ...pagedDispatchJobOptions('activitypub'),
  },
)
export const ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB = defineBackgroundJob<RecoverDistributionsData>(
  DOMAIN,
  {
    name: 'recoverDistributions',
    priority: PRIORITY_DISPATCH,
    ordering: PUBLISHING_ORDERING,
    ...DELIVERY,
    ...pagedDispatchJobOptions('activitypub'),
  },
)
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
  ACTIVITYPUB_SYNC_POST_JOB,
  ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB,
  ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB,
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_RETRY_DELIVERY_JOB,
  ACTIVITYPUB_HELD_DELIVERY_JOB,
  ACTIVITYPUB_PROCESS_DELIVERY_JOB,
] as const
