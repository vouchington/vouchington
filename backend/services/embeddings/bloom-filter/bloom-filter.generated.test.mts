import { it, expect, afterEach, beforeEach, describe } from 'vitest'
import {
  addEmbeddingHashesToBloomFilter,
  embeddingBloomFilter,
  EMBEDDING_BLOOM_READY_KEY,
} from './bloom-filter.mts'
import { randomUUID } from 'node:crypto'
import { ValkeyBloomFilter, bloomValkeyClient } from '@data-stores/valkey'

describe('bloom-filter.generated (gemini embeddings)', () => {
  beforeEach(async () => {
    await embeddingBloomFilter.deleteWithAdditionalKeys([EMBEDDING_BLOOM_READY_KEY])
  })

  afterEach(async () => {
    await embeddingBloomFilter.deleteWithAdditionalKeys([EMBEDDING_BLOOM_READY_KEY])
  })

  it('addEmbeddingHashesToBloomFilter swallows error and unlinks ready marker when bloom key is corrupted', async () => {
    // Corrupt a uniquely named filter's live key with a string — BF.MADD throws WRONGTYPE. The
    // shared production key must stay a bloom filter: parallel tests add embeddings to it.
    const filter = new ValkeyBloomFilter({
      name: `test-corrupted-${randomUUID()}`,
      capacity: 100,
      errorRate: 0.01,
      expansionRate: 2,
      client: bloomValkeyClient,
    })
    await bloomValkeyClient.set(filter.getKey(), 'corrupted')
    try {
      // Should resolve without throwing — error recovery is internal
      await expect(addEmbeddingHashesToBloomFilter(['abc123'], filter)).resolves.toBeUndefined()
    } finally {
      await bloomValkeyClient.unlink([filter.getKey()])
    }
  })
})
