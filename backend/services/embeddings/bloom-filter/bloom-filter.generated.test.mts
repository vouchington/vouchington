import { it, expect, describe, vi } from 'vitest'
import { createBloomFilterAdder } from './bloom-filter.mts'
import { randomUUID } from 'node:crypto'
import { ValkeyBloomFilter, bloomValkeyClient } from '@data-stores/valkey'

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
    const enqueueRebuild = vi.fn<() => Promise<undefined>>(async () => undefined)
    const add = createBloomFilterAdder({ filter, readyKey, enqueueRebuild })
    await bloomValkeyClient.set(filter.getKey(), 'corrupted')
    await bloomValkeyClient.set(readyKey, '1')
    try {
      // Should resolve without throwing — error recovery is internal
      await expect(add(['abc123'])).resolves.toBeUndefined()
      expect(await bloomValkeyClient.exists([readyKey])).toBe(0)
      expect(enqueueRebuild).toHaveBeenCalledTimes(1)
    } finally {
      await bloomValkeyClient.unlink([filter.getKey(), readyKey])
    }
  })
})
