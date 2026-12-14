import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import { PRIORITY_DEFAULT, PSQL_RETRY_OPTIONS } from '../config.mts'
import type { JobOptions } from 'glide-mq'

export const PARTITION_CLEANUP_MAX_PARTITIONS = 50
export const PARTITION_DRAIN_LIMITS = {
  batchSize: 5_000,
  minBatches: 4,
  maxBatches: 50,
} as const
export const partitionCleanupConfig = new DynamicConfig({
  key: 'psql-partition-cleanup-config',
  fieldTypes: {
    max_partitions_per_run: 'number',
    concurrency: 'number',
    drain_batch_size: 'number',
    drain_max_batches: 'number',
  },
  defaultFields: {
    max_partitions_per_run: 5,
    concurrency: 1,
    drain_batch_size: 1_000,
    drain_max_batches: 10,
  },
})

export function getPartitionCleanupLimit(): number {
  return getBoundedPositiveIntegerField(partitionCleanupConfig, 'max_partitions_per_run', {
    defaultValue: 5,
    maxValue: PARTITION_CLEANUP_MAX_PARTITIONS,
  })
}

export function getPartitionDrainOptions(): { batchSize: number; maxBatches: number } {
  const configuredMaxBatches = getBoundedPositiveIntegerField(
    partitionCleanupConfig,
    'drain_max_batches',
    {
      defaultValue: 10,
      maxValue: PARTITION_DRAIN_LIMITS.maxBatches,
    },
  )
  return {
    batchSize: getBoundedPositiveIntegerField(partitionCleanupConfig, 'drain_batch_size', {
      defaultValue: 1_000,
      maxValue: PARTITION_DRAIN_LIMITS.batchSize,
    }),
    maxBatches:
      configuredMaxBatches >= PARTITION_DRAIN_LIMITS.minBatches ? configuredMaxBatches : 10,
  }
}

export function getPartitionCleanupJobOptions(): JobOptions {
  return {
    priority: PRIORITY_DEFAULT,
    ...PSQL_RETRY_OPTIONS,
    removeOnComplete: 100,
    removeOnFail: 100,
    ordering: {
      key: 'psql:partition-cleanup',
      concurrency: getBoundedPositiveIntegerField(partitionCleanupConfig, 'concurrency', {
        defaultValue: 1,
        maxValue: 1,
      }),
    },
  }
}
