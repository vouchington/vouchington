import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import onError from '@modules/on-error'
import { createEmbeddingQueryHash } from '@voucha/types/embedding-content'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { lookupExistingEmbeddings } from '../lookup.mts'
import { insertCentralizedEmbedding } from '../insert-centralized-embedding.mts'
import { EMBEDDINGS_TABLE } from '../config.mts'
import { requireDenseEmbedding } from '../single/require-dense-embedding.mts'

const ONE_DAY_SECONDS = 60 * 60 * 24
const SEARCH_EMBEDDING_TIMEOUT_MS = 6_000

export const searchEmbeddingCache = new ValkeyCache({
  ...cacheDefinitions.search_embeddings,
  prefix: `${EMBEDDINGS_TABLE}_search_embeddings`,
  ttlSeconds: ONE_DAY_SECONDS,
  mode: 'json',
  // Disable stale-while-revalidate: re-fetching has provider cost and the embedding
  // is deterministic for a normalized query, so SWR provides no freshness benefit.
  staleRefresh: false,
})

// Bound request latency including pool checkout and Bloom IO. A late insert
// can still finish and publish its hash after the caller stops waiting.
async function boundedCacheOperation<T>(operation: Promise<T>): Promise<T | undefined> {
  const deadline = Promise.withResolvers<never>()
  const timer = setTimeout(() => deadline.reject(new Error('Search embedding cache timeout')), 250)
  try {
    return await Promise.race([operation, deadline.promise])
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    return undefined
  } finally {
    clearTimeout(timer)
  }
}

async function fetchEmbedding(normalizedQuery: string, hash: Buffer): Promise<number[]> {
  const rows = await boundedCacheOperation(lookupExistingEmbeddings([hash]))
  const stored = rows?.get(hash.toString('hex'))
  if (stored) return requireDenseEmbedding(stored.embedding)

  const abortSignal = AbortSignal.timeout(SEARCH_EMBEDDING_TIMEOUT_MS)
  const { createEmbedding } = await import('../single/request.mts')
  const result = await createEmbedding(normalizedQuery, {
    entityType: 'search',
    abortSignal,
  })
  const embedding = requireDenseEmbedding(result.embedding)
  await boundedCacheOperation(insertCentralizedEmbedding(hash, embedding, result.tokens))
  return embedding
}

export async function getCachedSearchEmbedding(query: string): Promise<number[]> {
  const normalized = normalizeSearchEmbeddingQuery(query)
  const hash = createEmbeddingQueryHash(normalized)
  const key = hash.toString('hex')
  const cached = await searchEmbeddingCache.get(key).catch(onError)
  if (cached != null) return requireDenseEmbedding(cached)
  const result = await fetchEmbedding(normalized, hash)
  // Publish the cached vector before returning so the next request avoids a paid model call.
  await searchEmbeddingCache.set(key, result).catch(onError)
  return result
}

export function normalizeSearchEmbeddingQuery(query: string): string {
  return query.trim().replaceAll(/\s+/g, ' ').toLowerCase()
}
