import { createHash } from 'node:crypto'
import { cleanupPartitions } from '@data-stores/psql/migrate'
import { enqueueCleanupPartitionsContinuation } from '@queues/psql/enqueues'
import {
  dataRetentionConfig,
  getDataRetentionLimits,
  getMcpCallAuditRetentionDays,
} from '@services/data-retention/config'
import {
  getReviewDisputeHistoryRetentionMonths,
  reviewDisputeHistoryRetentionConfig,
} from '@services/data-retention/review-dispute-history-config'
import { getPartitionCleanupLimit, partitionCleanupConfig } from '@queues/psql/config'
import type { PsqlPartitionJobData } from '@queues/psql/types'

export type PartitionCleanupDependencies = {
  cleanupPartitions: typeof cleanupPartitions
}

export async function processMonthlyPartitionCleanup(
  continuation: PsqlPartitionJobData['partitionContinuation'],
  dependencies?: Partial<PartitionCleanupDependencies>,
  jobId?: string,
) {
  await Promise.all([
    partitionCleanupConfig.waitForInitialization(),
    dataRetentionConfig.waitForInitialization(),
    reviewDisputeHistoryRetentionConfig.waitForInitialization(),
  ])
  const partitionReferenceDate = continuation ? new Date(continuation.referenceDate) : new Date()
  if (!Number.isFinite(partitionReferenceDate.getTime()))
    throw new Error('Invalid partition cleanup reference date')
  const partitionResult = await (dependencies?.cleanupPartitions ?? cleanupPartitions)(
    partitionReferenceDate,
    {
      feedbackBatchSize: getDataRetentionLimits().batchSize,
      limit: getPartitionCleanupLimit(),
      after: continuation?.after,
      reviewDisputeRetentionMonths: getReviewDisputeHistoryRetentionMonths(),
      mcpCallAuditRetentionDays: getMcpCallAuditRetentionDays(),
    },
  )
  if (partitionResult.hasMore) {
    if (!jobId || !partitionResult.nextCursor)
      throw new Error('Partition cleanup continuation needs a job ID and cursor')
    await enqueueCleanupPartitionsContinuation({
      rootJobId: continuation?.rootJobId ?? createHash('sha256').update(jobId).digest('hex'),
      step: (continuation?.step ?? 0) + 1,
      referenceDate: partitionReferenceDate.toISOString(),
      after: partitionResult.nextCursor,
    })
  }
  return partitionResult
}
