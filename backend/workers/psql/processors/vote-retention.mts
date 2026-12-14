import { enqueueDataRetentionContinuation } from '@queues/psql/enqueues'
import type { VoteRetentionContinuationData } from '@queues/psql/types'
import {
  runVoteRetentionCleanupPage,
  type VoteRetentionCleanupOptions,
} from '@services/data-retention'
import { dataRetentionConfig, getDataRetentionLimits } from '@services/data-retention/config'

type VoteRetentionResult = Awaited<ReturnType<typeof runVoteRetentionCleanupPage>>

export async function enqueueVoteRetentionContinuationIfNeeded(
  result: VoteRetentionResult,
  jobId: string | undefined,
): Promise<void> {
  const next: VoteRetentionContinuationData = {
    voteTables: result.supersededVoteBallots.flatMap(page =>
      page.hasMore ? [page.voteTable] : [],
    ),
    userAgentStrings: result.orphanedUserAgentStrings.hasMore,
  }
  if (next.voteTables.length === 0 && !next.userAgentStrings) return
  if (!jobId) throw new Error('vote retention job requires an id for continuation')
  await enqueueDataRetentionContinuation(jobId, next)
}

function requireVoteRetentionSelection(
  data: Partial<VoteRetentionContinuationData> | undefined,
): VoteRetentionContinuationData {
  if (!data || !Array.isArray(data.voteTables) || typeof data.userAgentStrings !== 'boolean') {
    throw new Error('continueVoteRetentionCleanup job requires family selection')
  }
  return data as VoteRetentionContinuationData
}

/** Runs one bounded vote retention continuation page and chains further pages if needed. */
export async function processVoteRetentionContinuation(
  data: Partial<VoteRetentionContinuationData> | undefined,
  jobId: string | undefined,
  options?: VoteRetentionCleanupOptions,
) {
  const selection = requireVoteRetentionSelection(data)
  // ast-grep-ignore: no-three-sequential-awaits -- initialization publishes batch_size and max_batches_per_run read by getDataRetentionLimits; the bounded page result supplies the continuation cursor
  await dataRetentionConfig.waitForInitialization()
  const result = await runVoteRetentionCleanupPage(getDataRetentionLimits(), selection, options)
  await enqueueVoteRetentionContinuationIfNeeded(result, jobId)
  return result
}
