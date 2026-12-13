import { enqueueTerminalActivityRetention } from '@queues/psql/enqueues/activitypub-terminal-retention'
import {
  cleanupFollowerDistributionPage,
  type FederationRetentionResult,
} from '@services/data-retention/cleanup-federation'
import { processRetainedSweep } from '@data-stores/valkey-glide-mq'
import { dataRetentionConfig, getDataRetentionLimits } from '@services/data-retention/config'
import type { cleanupActivityPubTerminalIdentities } from '@services/data-retention/cleanup-activitypub-tombstones'
import type { TerminalActivityRetentionData } from '@queues/psql/types'
import type { Job } from 'glide-mq'

/** One production processor factory; family dispatch and page limits use the same service contract. */
export function createTerminalActivityRetentionProcessor(
  cleanupFamily: typeof cleanupActivityPubTerminalIdentities,
  cleanupFollowers = cleanupFollowerDistributionPage,
) {
  return async (
    job: Pick<Job<TerminalActivityRetentionData>, 'data' | 'updateData' | 'moveToDelayed'>,
  ) => {
    await dataRetentionConfig.waitForInitialization()
    const { family } = job.data
    const limits = getDataRetentionLimits()
    return processRetainedSweep(job, () =>
      family === 'followerDistributions' ? cleanupFollowers(limits) : cleanupFamily(family, limits),
    )
  }
}

/** The daily job already committed real bounded work; admit only its still-pending families. */
export async function admitPendingTerminalActivityRetention(
  result: Pick<
    FederationRetentionResult,
    'followerDistributions' | 'terminalFollowIdentities' | 'terminalLikeIdentities'
  >,
): Promise<void> {
  const pending: TerminalActivityRetentionData['family'][] = []
  if (result.terminalFollowIdentities.hasMore) pending.push('follow')
  if (result.terminalLikeIdentities.hasMore) pending.push('like')
  if (result.followerDistributions.hasMore) pending.push('followerDistributions')
  if (pending.length > 0) await enqueueTerminalActivityRetention(pending)
}
