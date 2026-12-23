import { enqueueTerminalActivityRetention } from '@queues/psql/enqueues/activitypub-terminal-retention'
import { cleanupFollowerDistributionPage } from '@services/data-retention/cleanup-federation'
import { processRetainedSweep } from '@data-stores/valkey-glide-mq'
import { dataRetentionConfig, getDataRetentionLimits } from '@services/data-retention/config'
import type { cleanupActivityPubTerminalIdentities } from '@services/data-retention/cleanup-activitypub-tombstones'
import type { TerminalActivityRetentionData } from '@queues/psql/types'
import type { Job } from 'glide-mq'

/** One production processor factory; family dispatch and page limits use the same service contract. */
export function createTerminalActivityRetentionProcessor(
  cleanupFollowIdentities: typeof cleanupActivityPubTerminalIdentities,
  cleanupFollowers = cleanupFollowerDistributionPage,
) {
  return async (
    job: Pick<Job<TerminalActivityRetentionData>, 'data' | 'updateData' | 'moveToDelayed'>,
  ) => {
    await dataRetentionConfig.waitForInitialization()
    const { family } = job.data
    const limits = getDataRetentionLimits()
    return processRetainedSweep(job, () =>
      family === 'followerDistributions'
        ? cleanupFollowers(limits)
        : cleanupFollowIdentities(limits),
    )
  }
}

export function seedTerminalActivityRetention() {
  return enqueueTerminalActivityRetention(['follow', 'followerDistributions'])
}
