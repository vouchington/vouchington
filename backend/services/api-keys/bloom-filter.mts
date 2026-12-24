import { getApiKeyBloomBatchSize } from './work-limits.mts'
import { ValkeyBloomFilter, bloomValkeyClient } from '@data-stores/valkey'
import { read } from '@data-stores/psql'
import { readKeysetPages } from '@data-stores/psql/keyset-pages'
import sql from 'sql-template-strings'
import onError from '@modules/on-error'
import { enqueueRebuildBloomFilter } from '@queues/bloom-filters/enqueues'

function getApiKeyBloomFilter() {
  return new ValkeyBloomFilter({
    name: 'api-keys',
    capacity: 100_000,
    errorRate: 0.001,
    batchSize: getApiKeyBloomBatchSize(),
    client: bloomValkeyClient,
  })
}

// Marker key set after each successful rebuild — used by warmup as a reliable
// readiness check instead of a bloom membership probe (which can false-positive).
const BLOOM_READY_KEY = 'bloom-filter:api-keys:ready'

/**
 * Check if a key hash might be in the API key bloom filter.
 * Returns `true` (maybe present), `false` (definitely not present),
 * or `null` (filter not ready or connection error — caller should fall back to DB).
 */
export async function checkApiKeyBloomFilter(keyHash: Buffer): Promise<boolean | null> {
  try {
    const result = await getApiKeyBloomFilter().existsIfReady(
      BLOOM_READY_KEY,
      keyHash.toString('hex'),
    )
    if (result === null) await enqueueRebuildBloomFilter({ filter: 'api-keys' })
    return result
  } catch {
    return null
  }
}

/**
 * Add a key hash to the bloom filter.
 * On failure, if the filter was previously marked ready, invalidates the readiness marker
 * and enqueues a rebuild — callers fall back to DB until completeness is restored.
 * Skips invalidation if the filter was never ready (e.g. first warmup not yet complete).
 */
export async function addKeyHashToBloomFilter(keyHash: Buffer): Promise<void> {
  try {
    await getApiKeyBloomFilter().addOrThrow([keyHash.toString('hex')])
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    try {
      const removed = await bloomValkeyClient.unlink([BLOOM_READY_KEY])
      if (removed > 0) {
        await enqueueRebuildBloomFilter({ filter: 'api-keys' })
      }
    } catch (unlinkErr) {
      onError(unlinkErr instanceof Error ? unlinkErr : new Error(String(unlinkErr)))
    }
  }
}

/** One page of active key hashes in hash order, read through `idx_api_keys__key_hash`. */
export async function readApiKeyHashBloomPage(afterHashHex: string, limit: number) {
  const { rows } = await read<{ key_hash_hex: string }>(sql`/* readApiKeyHashBloomPage */
    SELECT encode(key_hash, 'hex') AS key_hash_hex
    FROM api_keys
    WHERE revoked_at IS NULL AND key_hash > decode(${afterHashHex}, 'hex')
    ORDER BY key_hash LIMIT ${limit}
  `)
  return rows
}

async function* apiKeyHashBatchesFromDb(): AsyncGenerator<string[]> {
  const pages = readKeysetPages<{ key_hash_hex: string }>({
    batchSize: getApiKeyBloomBatchSize(),
    // A rebuild is complete: a row cap would mark a partial filter ready.
    maxRows: Number.POSITIVE_INFINITY,
    // An empty hash sorts before every key hash, so every page is one statement.
    readPage: (after, limit) => readApiKeyHashBloomPage(after?.key_hash_hex ?? '', limit),
  })
  for await (const page of pages) yield page.map(row => row.key_hash_hex)
}

/**
 * Rebuild the API key bloom filter from scratch using all active API key hashes.
 * Uses atomic RENAME for zero-downtime updates.
 * Sets BLOOM_READY_KEY after the atomic rename so warmup can safely detect readiness.
 */
export async function rebuildApiKeyBloomFilter(): Promise<void> {
  await getApiKeyBloomFilter().rebuildFromStream(apiKeyHashBatchesFromDb())
  await bloomValkeyClient.set(BLOOM_READY_KEY, '1')
}

/**
 * Warm up the API key bloom filter on worker startup.
 * Checks the rebuild-complete marker (set by rebuildApiKeyBloomFilter after atomic rename)
 * rather than a bloom membership probe, avoiding false-positive misdetection.
 */
export async function warmUpApiKeyBloomFilter(): Promise<void> {
  if (await getApiKeyBloomFilter().isReady(BLOOM_READY_KEY)) return

  /* c8 ignore next -- lint-only fire-and-forget enqueue disposition. */
  void enqueueRebuildBloomFilter({ filter: 'api-keys' })
}
