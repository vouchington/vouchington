import { createHash } from 'node:crypto'
import { processFirstSplit, sweepFirstSplits } from './first-split.mts'
import { dataRetentionConfig, getClassifierRetentionDays } from '@services/data-retention/config'
import {
  createMonthlyPartitions,
  createClassifierResultRange,
  retireClassifierResultRange,
  createUserDataRequestRange,
  retireUserDataRequestRange,
  cleanupPartitions,
} from '@data-stores/psql/migrate'
import { enqueueCleanupPartitionsContinuation } from '@queues/psql/enqueues'
import {
  getPartitionCleanupLimit,
  getPartitionDrainOptions,
  partitionCleanupConfig,
} from '@queues/psql/enqueues/partition-cleanup-config'
import type { PsqlPartitionJobData } from '@queues/psql/types'

export type PartitionCleanupDependencies = {
  createPartitions: typeof createMonthlyPartitions
  cleanupPartitions: typeof cleanupPartitions
}

export async function processPartitionCreation(
  data: PsqlPartitionJobData = {},
  dependencies: Partial<PartitionCleanupDependencies> = {},
) {
  if (data.firstSplit) return processFirstSplit(data.firstSplit, data.firstSplitWake)
  if (data.classifierRange) return createClassifierResultRange(data.classifierRange)
  if (data.requestRange) return createUserDataRequestRange(data.requestRange)
  return (dependencies.createPartitions ?? createMonthlyPartitions)()
}

export async function processPartitionCleanup(
  data: PsqlPartitionJobData | undefined,
  dependencies?: Partial<PartitionCleanupDependencies>,
  jobId?: string,
) {
  if (data?.classifierRange) {
    await dataRetentionConfig.waitForInitialization()
    return retireClassifierResultRange(data.classifierRange, getClassifierRetentionDays())
  }
  if (data?.requestRange) return retireUserDataRequestRange(data.requestRange)
  const continuation = data?.partitionContinuation
  if (!continuation) await sweepFirstSplits()
  await partitionCleanupConfig.waitForInitialization()
  const partitionReferenceDate = continuation ? new Date(continuation.referenceDate) : new Date()
  if (!Number.isFinite(partitionReferenceDate.getTime()))
    throw new Error('Invalid partition cleanup reference date')
  const partitionResult = await (dependencies?.cleanupPartitions ?? cleanupPartitions)(
    partitionReferenceDate,
    {
      limit: getPartitionCleanupLimit(),
      after: continuation?.after,
      drain: getPartitionDrainOptions(),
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
