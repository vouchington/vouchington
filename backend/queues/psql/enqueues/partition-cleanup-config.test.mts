import { afterEach, describe, expect, it } from 'vitest'
import {
  getPartitionCleanupMaxHeldRows,
  partitionCleanupConfig,
  PARTITION_CLEANUP_HELD_ROWS_DEFAULT,
} from './partition-cleanup-config.mts'

describe('held partition rebuild switch', () => {
  afterEach(() => {
    partitionCleanupConfig.fields.set('held_rebuild_enabled', true)
  })

  it('is on by default and bounded by the row cap', () => {
    expect(getPartitionCleanupMaxHeldRows()).toBe(PARTITION_CLEANUP_HELD_ROWS_DEFAULT)
  })

  it('leaves no cap, so every held partition stays whole, once switched off', () => {
    partitionCleanupConfig.fields.set('held_rebuild_enabled', false)
    expect(getPartitionCleanupMaxHeldRows()).toBeUndefined()
  })
})
