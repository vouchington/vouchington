import { ValkeyBloomFilter, bloomValkeyClient } from '@data-stores/valkey'
import { unlinkBloomReadyThenRebuild } from '@data-stores/valkey/bloom-invalidation-retry'
import { bloomRebuildTokenKey } from 'valkyries/bloom-filter'
import { enqueueCoveringBloomRebuild } from '@queues/bloom-filters/enqueues'
import type { RebuildBloomFilterData } from '@queues/bloom-filters/types'
import onError from '@modules/on-error'

export const EMBEDDING_BLOOM_READY_KEY = 'bloom-filter:gemini-embedding-2:ready'

/**
 * Bloom filter instance for tracking existing embeddings
 * Used to avoid DB lookups for content that definitely hasn't been embedded yet
 *
 * Parameters:
 * - 100K starting capacity with auto-expansion (expansion rate of 2, cascades when full)
 * - 0.01% false positive rate
 *
 * Why ValkeyBloomFilter?
 * - Uses RedisBloom's BF.* commands (battle-tested, optimized)
 * - BF.MEXISTS checks multiple items in a single roundtrip
 * - EXPANSION allows cascading sub-filters (200K, 400K, etc.) when capacity exceeded
 */
export const embeddingBloomFilter = new ValkeyBloomFilter({
  name: 'gemini-embedding-2',
  capacity: 100_000,
  errorRate: 0.0001, // 0.01%
  expansionRate: 2,
  client: bloomValkeyClient,
})

/**
 * Adds hashes to a bloom filter. If the add fails, the error is reported, the filter's own ready
 * marker and rebuild token are unlinked and a rebuild is enqueued when either existed, or whenever
 * the unlink had to be retried. The filter, its ready marker and the rebuild are passed together so
 * an instance never touches another filter's keys.
 */
export function createBloomFilterAdder({
  filter,
  readyKey,
  enqueueRebuild,
  rebuildData,
}: {
  filter: ValkeyBloomFilter
  readyKey: string
  enqueueRebuild: (data: RebuildBloomFilterData) => Promise<unknown>
  rebuildData: RebuildBloomFilterData
}): (hexHashes: string[]) => Promise<void> {
  return async function addHashes(hexHashes: string[]): Promise<void> {
    try {
      await filter.addOrThrow(hexHashes)
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)))
      await unlinkBloomReadyThenRebuild({
        readyKey,
        tokenKey: bloomRebuildTokenKey(readyKey),
        enqueueCoveringRebuild: () => enqueueRebuild(rebuildData),
        onError,
      })
    }
  }
}

export const addEmbeddingHashesToBloomFilter = createBloomFilterAdder({
  filter: embeddingBloomFilter,
  readyKey: EMBEDDING_BLOOM_READY_KEY,
  enqueueRebuild: enqueueCoveringBloomRebuild,
  rebuildData: { filter: 'embedding' },
})
