import { createBackgroundEnqueue } from '@queues/background/enqueues'
import {
  RECONCILE_COMMUNITY_BAN_JOB,
  COMMUNITY_BAN_SWEEP_JOB,
} from '@queues/background/enqueues/community-ban-reconciliation-jobs'

export const enqueueCommunityBanReconciliation = createBackgroundEnqueue(
  RECONCILE_COMMUNITY_BAN_JOB,
)
export const enqueueCommunityBanSweep = createBackgroundEnqueue(COMMUNITY_BAN_SWEEP_JOB)
