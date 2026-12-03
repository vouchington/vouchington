import { createHash } from 'node:crypto'
import { cleanupPartitions } from '@data-stores/psql/migrate'
import { enqueueCleanupPartitionsContinuation } from '@queues/psql/enqueues'
import { getDataRetentionLimits } from '@services/data-retention/config'
import { loadMonthlyPartitionRetentionOverrides } from '@services/data-retention/monthly-partition-retention'
import {
  getPartitionCleanupLimit,
  getPartitionCleanupMaxHeldRows,
  partitionCleanupConfig,
} from '@queues/psql/enqueues/partition-cleanup-config'
import type { PsqlPartitionJobData } from '@queues/psql/types'

export type PartitionCleanupDependencies = {
  cleanupPartitions: typeof cleanupPartitions
}

export async function processMonthlyPartitionCleanup(
  data: PsqlPartitionJobData | undefined,
  dependencies?: Partial<PartitionCleanupDependencies>,
  jobId?: string,
) {
  const continuation = data?.partitionContinuation
  const scheduledAiUsageRebuild = data?.scheduledAiUsageRebuild
  const [retention] = await Promise.all([
    loadMonthlyPartitionRetentionOverrides(),
    partitionCleanupConfig.waitForInitialization(),
  ])
  const partitionReferenceDate = continuation ? new Date(continuation.referenceDate) : new Date()
  if (!Number.isFinite(partitionReferenceDate.getTime()))
    throw new Error('Invalid partition cleanup reference date')
  const partitionResult = await (dependencies?.cleanupPartitions ?? cleanupPartitions)(
    partitionReferenceDate,
    {
      feedbackBatchSize: getDataRetentionLimits().batchSize,
      limit: getPartitionCleanupLimit(),
      maxHeldRows: getPartitionCleanupMaxHeldRows(),
      after: continuation?.after,
      scheduledAiUsageRebuild: scheduledAiUsageRebuild === true,
      ...retention,
    },
  )
  if (partitionResult.hasMore) {
    if (!jobId || !partitionResult.nextCursor)
      throw new Error('Partition cleanup continuation needs a job ID and cursor')
    await enqueueCleanupPartitionsContinuation(
      {
        rootJobId: continuation?.rootJobId ?? createHash('sha256').update(jobId).digest('hex'),
        step: (continuation?.step ?? 0) + 1,
        referenceDate: partitionReferenceDate.toISOString(),
        after: partitionResult.nextCursor,
      },
      scheduledAiUsageRebuild,
    )
  }
  return partitionResult
}
