import { getApiKeyBloomBatchSize } from './work-limits.mts'
import { ValkeyBloomFilter, bloomValkeyClient } from '@data-stores/valkey'
import { write } from '@data-stores/psql'
import { readKeysetPages } from '@vouchington/postgres'
import sql from 'sql-template-strings'
import onError from '@modules/on-error'
import {
  enqueueCoveringBloomRebuild,
  enqueueRebuildBloomFilter,
} from '@queues/bloom-filters/enqueues'
import { unlinkBloomReadyThenRebuild } from '@data-stores/valkey/bloom-invalidation-retry'
import { bloomRebuildTokenKey, publishBloomReadyAfterRebuild } from 'valkyries/bloom-filter'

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

async function enqueueCoveringRebuild(): Promise<void> {
  await enqueueCoveringBloomRebuild({ filter: 'api-keys' })
}

/**
 * Add a key hash to the bloom filter.
 * On failure, the readiness marker and the token of any running rebuild are unlinked and a
 * covering rebuild is enqueued — callers fall back to DB until completeness is restored. A step
 * that fails because Valkey is unreachable is retried in this process.
 * Nothing is enqueued if the filter was never ready and no rebuild is running, unless the unlink
 * had to be retried: a retried invalidation always enqueues.
 */
export async function addKeyHashToBloomFilter(keyHash: Buffer): Promise<void> {
  try {
    await getApiKeyBloomFilter().addOrThrow([keyHash.toString('hex')])
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    await unlinkBloomReadyThenRebuild({
      readyKey: BLOOM_READY_KEY,
      tokenKey: bloomRebuildTokenKey(BLOOM_READY_KEY),
      enqueueCoveringRebuild,
      onError,
    })
  }
}

/**
 * One page of active key hashes in hash order, read through `idx_api_keys__key_hash`. Read from the
 * primary: a key added just before the rebuild reserved its building filter is only in the pages.
 */
async function readApiKeyHashBloomPage(afterHashHex: string, limit: number) {
  const { rows } = await write<{ key_hash_hex: string }>(sql`/* readApiKeyHashBloomPage */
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
 * Sets BLOOM_READY_KEY after the atomic rename so warmup can safely detect readiness, unless an
 * add failed during the rebuild, which asks for another one instead.
 */
export async function rebuildApiKeyBloomFilter(): Promise<void> {
  await publishBloomReadyAfterRebuild({
    client: bloomValkeyClient,
    tokenKey: bloomRebuildTokenKey(BLOOM_READY_KEY),
    readyKeys: [BLOOM_READY_KEY],
    value: '1',
    rebuild: () => getApiKeyBloomFilter().rebuildFromStream(apiKeyHashBatchesFromDb()),
    requestRebuild: enqueueCoveringRebuild,
  })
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
