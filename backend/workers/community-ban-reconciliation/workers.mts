import { createWorker, processRetainedSweep } from '@data-stores/valkey-glide-mq'
import {
  QUEUE_NAME,
  RECONCILE_COMMUNITY_BAN_JOB,
  type CommunityBanReconciliationData,
} from '@queues/community-ban-reconciliation/config'
import { communityBanReconciliationQueue } from '@queues/community-ban-reconciliation/queues'
import { processCommunityBanReconciliation } from '@services/communities/bans/reconcile-membership'

export async function createCommunityBanReconciliationWorker() {
  await communityBanReconciliationQueue.setGlobalConcurrency(1)
  return createWorker<CommunityBanReconciliationData>(
    QUEUE_NAME,
    async job => {
      if (job.name !== RECONCILE_COMMUNITY_BAN_JOB) throw new Error('Unknown community ban job')
      if (job.data.id) return processCommunityBanReconciliation(job.data.id)

      return processRetainedSweep(job, async () => ({
        hasMore: await processCommunityBanReconciliation(),
      }))
    },
    { dedicatedCommandClient: true, concurrency: 1 },
  )
}
