import { processRetainedSweep } from '@data-stores/valkey-glide-mq'
import { backgroundHandler } from '@queues/background/enqueues/define-handler'
import {
  COMMUNITY_BAN_SWEEP_JOB,
  RECONCILE_COMMUNITY_BAN_JOB,
} from '@queues/background/enqueues/community-ban-reconciliation-jobs'
import { processCommunityBanReconciliation } from '@services/communities/bans/reconcile-membership'

export const communityBanHandlers = [
  backgroundHandler(RECONCILE_COMMUNITY_BAN_JOB, job =>
    processCommunityBanReconciliation(job.data.id),
  ),
  backgroundHandler(COMMUNITY_BAN_SWEEP_JOB, job =>
    processRetainedSweep(job, async () => ({
      hasMore: await processCommunityBanReconciliation(),
    })),
  ),
]
