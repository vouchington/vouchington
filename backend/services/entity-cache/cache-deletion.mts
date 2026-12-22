import { getEntityCacheWorkLimit } from './work-limits.mts'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { retrySaturationError } from 'valkyries'
import onError from '@modules/on-error'

type InvalidateFunction<Keys extends unknown[] = unknown[]> = (...keys: Keys) => Promise<void>
type CacheDeleteGroups = Parameters<typeof ValkeyCache.deleteFromCaches>[0]

/** Publication reconciliation cannot acknowledge best-effort cache work. */
export async function deleteFromCachesInChunks(groups: CacheDeleteGroups): Promise<void> {
  const CACHE_DELETE_KEYS_PER_BATCH = getEntityCacheWorkLimit('delete_keys_per_batch')
  const maxKeys = Math.max(0, ...groups.map(group => group.keys.length))
  async function deleteNextChunk(start: number): Promise<void> {
    if (start >= maxKeys) return
    await retrySaturationError(() =>
      ValkeyCache.deleteFromCaches(
        groups.map(({ cache, keys }) => ({
          cache,
          keys: keys.slice(start, start + CACHE_DELETE_KEYS_PER_BATCH),
        })),
      ),
    )
    await deleteNextChunk(start + CACHE_DELETE_KEYS_PER_BATCH)
  }
  await deleteNextChunk(0)
}

export function wrap<Keys extends unknown[]>(
  fn: InvalidateFunction<Keys>,
): InvalidateFunction<Keys> {
  return async (...keys) => {
    try {
      await fn(...keys)
    } catch (err) {
      onError(err as Error)
    }
  }
}
