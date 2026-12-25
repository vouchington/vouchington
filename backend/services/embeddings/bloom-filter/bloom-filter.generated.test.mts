import { it, expect, describe, vi } from 'vitest'
import { createBloomFilterAdder } from './bloom-filter.mts'
import type { RebuildBloomFilterData } from '@queues/bloom-filters/types'
import { randomUUID } from 'node:crypto'
import { ValkeyBloomFilter, bloomValkeyClient } from '@data-stores/valkey'
import { retryPendingBloomInvalidationsNow } from '@data-stores/valkey/bloom-invalidation-retry'

describe('bloom-filter.generated (gemini embeddings)', () => {
  it('createBloomFilterAdder swallows the error and unlinks only its own ready marker when the bloom key is corrupted', async () => {
    // Corrupt a uniquely named filter's live key with a string — BF.MADD throws WRONGTYPE. The
    // adder is built from this filter's own keys, so the shared production filter and its ready
    // marker are never touched: parallel tests add embeddings to that filter.
    const filter = new ValkeyBloomFilter({
      name: `test-corrupted-${randomUUID()}`,
      capacity: 100,
      errorRate: 0.01,
      expansionRate: 2,
      client: bloomValkeyClient,
    })
    const readyKey = `${filter.getKey()}:ready`
    const enqueueRebuild = vi.fn<(data: RebuildBloomFilterData) => Promise<undefined>>(
      async () => undefined,
    )
    const add = createBloomFilterAdder({
      filter,
      readyKey,
      enqueueRebuild,
      rebuildData: { filter: 'embedding' },
    })
    await bloomValkeyClient.set(filter.getKey(), 'corrupted')
    await bloomValkeyClient.set(readyKey, '1')
    try {
      // Should resolve without throwing — error recovery is internal
      await expect(add(['abc123'])).resolves.toBeUndefined()
      expect(await bloomValkeyClient.exists([readyKey])).toBe(0)
      expect(enqueueRebuild).toHaveBeenCalledWith({ filter: 'embedding' })
    } finally {
      await bloomValkeyClient.unlink([filter.getKey(), readyKey])
    }
  })

  it('createBloomFilterAdder swallows a failing rebuild enqueue after unlinking its marker', async () => {
    const filter = new ValkeyBloomFilter({
      name: `test-corrupted-${randomUUID()}`,
      capacity: 100,
      errorRate: 0.01,
      expansionRate: 2,
      client: bloomValkeyClient,
    })
    const readyKey = `${filter.getKey()}:ready`
    // Fails once: a rebuild that never queues would stay pending in this worker's retry.
    const enqueueRebuild = vi
      .fn<(data: RebuildBloomFilterData) => Promise<undefined>>()
      .mockRejectedValueOnce(new Error('enqueue failed'))
      .mockResolvedValue(undefined)
    const add = createBloomFilterAdder({
      filter,
      readyKey,
      enqueueRebuild,
      rebuildData: { filter: 'embedding' },
    })
    await bloomValkeyClient.set(filter.getKey(), 'corrupted')
    await bloomValkeyClient.set(readyKey, '1')
    try {
      await expect(add(['abc123'])).resolves.toBeUndefined()
      expect(await bloomValkeyClient.exists([readyKey])).toBe(0)
      expect(enqueueRebuild).toHaveBeenCalledWith({ filter: 'embedding' })
    } finally {
      await retryPendingBloomInvalidationsNow()
      await bloomValkeyClient.unlink([filter.getKey(), readyKey])
    }
  })
})
