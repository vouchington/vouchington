import { createEnqueueFunction } from '@data-stores/valkey-glide-mq'
import {
  QUEUE_NAME,
  RECONCILE_COMMUNITY_BAN_JOB,
  RECONCILE_COMMUNITY_BAN_OPTIONS,
  type CommunityBanReconciliationData,
} from './config.mts'
import { communityBanReconciliationQueue } from './queues.mts'

export const enqueueCommunityBanReconciliation = createEnqueueFunction<
  CommunityBanReconciliationData,
  typeof RECONCILE_COMMUNITY_BAN_JOB
>({
  queue: communityBanReconciliationQueue,
  queueName: QUEUE_NAME,
  jobName: RECONCILE_COMMUNITY_BAN_JOB,
  defaults: RECONCILE_COMMUNITY_BAN_OPTIONS,
})
