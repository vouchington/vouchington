import { isFeatureFlagEnabled } from '@services/feature-flags'
import type { getCachedSearchEmbedding } from '@services/embeddings/search/get-cached'
import onError from '@modules/on-error'
import type { OmnisearchOptions } from './omnisearch-types.mts'

function reportFailure(err: unknown): undefined {
  onError(err instanceof Error ? err : new Error(String(err)))
  return undefined
}

// Start alongside word searches. A late lookup may warm the cache, but never starts a late search.
export async function queryEmbedding(
  options: OmnisearchOptions,
  lookupEmbedding: typeof getCachedSearchEmbedding,
): Promise<number[] | undefined> {
  const query = options.textSearchQuery?.trim()
  if (
    !options.currentUser ||
    !query ||
    options.group ||
    options.hasUnknownHashtag ||
    options.pastedUrlId !== undefined
  )
    return undefined
  const deadline = Promise.withResolvers<undefined>()
  const timer = setTimeout(() => deadline.resolve(undefined), 100)
  try {
    const enabled = await Promise.race([
      isFeatureFlagEnabled('semanticOmnisearch'),
      deadline.promise,
    ])
    if (!enabled) return undefined
    // Observe the lookup itself so a rejection after the deadline is still reported.
    return await Promise.race([lookupEmbedding(query).catch(reportFailure), deadline.promise])
  } catch (err) {
    return reportFailure(err)
  } finally {
    clearTimeout(timer)
  }
}

export async function fillMatches<T extends { id: string; storyId?: string | null }>(
  words: T[],
  limit: number,
  embedding: Promise<number[] | undefined>,
  search: (vector: number[]) => Promise<T[]>,
): Promise<T[]> {
  if (words.length >= limit) return words
  const vector = await embedding
  if (!vector) return words
  const ids = new Set(words.map(row => row.storyId ?? row.id))
  const matches = await search(vector).catch((err: unknown) => {
    onError(err instanceof Error ? err : new Error(String(err)))
    return []
  })
  return [...words, ...matches.filter(row => !ids.has(row.storyId ?? row.id))].slice(0, limit)
}
