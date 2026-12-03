import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  getPartitionCleanupMaxHeldRows,
  partitionCleanupConfig,
  PARTITION_CLEANUP_HELD_ROWS_DEFAULT,
} from './partition-cleanup-config.mts'

describe('held partition rebuild switch', () => {
  it('is on by default and bounded by the row cap', () => {
    expect(getPartitionCleanupMaxHeldRows()).toBe(PARTITION_CLEANUP_HELD_ROWS_DEFAULT)
  })

  it('leaves no cap, so every held partition stays whole, once switched off', () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(partitionCleanupConfig, { held_rebuild_enabled: false }),
    )
    expect(getPartitionCleanupMaxHeldRows()).toBeUndefined()
  })
})
