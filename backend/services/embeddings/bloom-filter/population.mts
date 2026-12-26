import { getEmbeddingBloomPopulationBatchSize } from '../batch/config.mts'
import { read, write } from '@data-stores/psql'
import { readKeysetPages } from '@vouchington/postgres'
import { bloomValkeyClient } from '@data-stores/valkey/clients'
import { bloomRebuildTokenKey, publishBloomReadyAfterRebuild } from 'valkyries/bloom-filter'
import { enqueueCoveringBloomRebuild } from '@queues/bloom-filters/enqueues'
import { EMBEDDING_BLOOM_READY_KEY, embeddingBloomFilter } from './bloom-filter.mts'

/**
 * One page of content hashes in primary key order. Read from the primary: a hash added just before
 * the rebuild reserved its building filter is only in the pages.
 */
async function readEmbeddingHashBloomPage(afterHashHex: string, limit: number) {
  const { rows } = await write<{ content_sha256_hex: string }>(
    `/* readEmbeddingHashBloomPage */
    SELECT encode(content_sha256, 'hex') AS content_sha256_hex
    FROM gemini_embedding_2_embeddings
    WHERE content_sha256 > decode($1, 'hex')
    ORDER BY content_sha256 LIMIT $2`,
    [afterHashHex, limit],
  )
  return rows
}

async function* hashBatchesFromDb(): AsyncGenerator<string[]> {
  const pages = readKeysetPages<{ content_sha256_hex: string }>({
    batchSize: getEmbeddingBloomPopulationBatchSize(),
    // A rebuild is complete: a row cap would mark a partial filter ready.
    maxRows: Number.POSITIVE_INFINITY,
    // An empty hash sorts before every content hash, so every page is one statement.
    readPage: (after, limit) => readEmbeddingHashBloomPage(after?.content_sha256_hex ?? '', limit),
  })
  for await (const page of pages) yield page.map(row => row.content_sha256_hex)
}

/**
 * Clears and rebuilds the embedding bloom filter from scratch.
 *
 * Zero-downtime: builds under a separate key then atomically renames to live key.
 * Reads embeddings a page at a time, holding no connection while a page is written to Valkey.
 * Rebuilds at 2× current row count per AGENTS.md to reduce immediate expansion chaining.
 */
export async function rebuildEmbeddingBloomFilter(): Promise<void> {
  const { rows } = await read<{ count: number }>(
    `/* rebuildEmbeddingBloomFilter */ SELECT COUNT(*)::int AS count FROM gemini_embedding_2_embeddings`,
    [],
  )
  const count: number = rows[0]?.count ?? 0
  const capacity = Math.max(embeddingBloomFilter.getConfig().capacity, 2 * count)
  await publishBloomReadyAfterRebuild({
    client: bloomValkeyClient,
    tokenKey: bloomRebuildTokenKey(EMBEDDING_BLOOM_READY_KEY),
    readyKeys: [EMBEDDING_BLOOM_READY_KEY],
    value: '1',
    rebuild: () => embeddingBloomFilter.rebuildFromStream(hashBatchesFromDb(), capacity),
    requestRebuild: () => enqueueCoveringBloomRebuild({ filter: 'embedding' }),
  })
}
