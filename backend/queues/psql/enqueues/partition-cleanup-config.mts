import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import { PRIORITY_DEFAULT, PSQL_RETRY_OPTIONS } from '../config.mts'
import type { JobOptions } from 'glide-mq'

export const PARTITION_CLEANUP_MAX_PARTITIONS = 50
export const PARTITION_CLEANUP_HELD_ROWS_DEFAULT = 5_000
export const PARTITION_CLEANUP_MAX_HELD_ROWS = 50_000
export const partitionCleanupConfig = new DynamicConfig({
  key: 'psql-partition-cleanup-config',
  fieldTypes: {
    max_partitions_per_run: 'number',
    concurrency: 'number',
    max_held_rows: 'number',
    held_rebuild_enabled: 'boolean',
  },
  defaultFields: {
    max_partitions_per_run: 5,
    concurrency: 1,
    max_held_rows: PARTITION_CLEANUP_HELD_ROWS_DEFAULT,
    held_rebuild_enabled: true,
  },
})

/**
 * Most protected rows one held partition may carry into its rebuild, bound as the SQL LIMIT.
 * Undefined while the runtime switch is off, which keeps every held partition whole as before.
 */
export function getPartitionCleanupMaxHeldRows(): number | undefined {
  const enabled = partitionCleanupConfig.fields.get('held_rebuild_enabled')
  if (enabled === false) return undefined
  return getBoundedPositiveIntegerField(partitionCleanupConfig, 'max_held_rows', {
    defaultValue: PARTITION_CLEANUP_HELD_ROWS_DEFAULT,
    maxValue: PARTITION_CLEANUP_MAX_HELD_ROWS,
  })
}

export function getPartitionCleanupLimit(): number {
  return getBoundedPositiveIntegerField(partitionCleanupConfig, 'max_partitions_per_run', {
    defaultValue: 5,
    maxValue: PARTITION_CLEANUP_MAX_PARTITIONS,
  })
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
