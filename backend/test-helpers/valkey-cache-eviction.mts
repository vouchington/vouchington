import { expect } from 'vitest'
import { valkeyEvents, type ValkeyCache } from 'valkyries'

/**
 * Runs a write and asserts that it evicted `key` from `cache`.
 *
 * Use it for a key that another test file or a queued job can evict. Priming such an entry and
 * waiting for the fill fails whenever that eviction lands first, and a later read cannot tell which
 * eviction it saw. Valkey events stay in this process, so another file's eviction never counts. This
 * process also runs listener jobs: finish one an earlier write queued for the same key first (with
 * `withEntityListenerCompletion`), or it can count in place of `write`.
 */
export async function expectValkeyEviction<T>(
  cache: ValkeyCache,
  key: string,
  write: () => PromiseLike<T>,
): Promise<T> {
  const [serializedKey] = cache.getPhysicalCacheKeys([key]).serializedKeys
  const { result, evicted } = await collectValkeyEvictions(cache, write)
  expect(evicted).toContain(serializedKey)
  return result
}

/** Runs a write and returns the serialized keys this process evicted from `cache` during it. */
export async function collectValkeyEvictions<T>(
  cache: ValkeyCache,
  write: () => PromiseLike<T>,
): Promise<{ result: T; evicted: string[] }> {
  const evicted: string[] = []
  const onDelete = (event: { cacheName: string; keys: string[] }) => {
    if (event.cacheName === cache.prefix) evicted.push(...event.keys)
  }
  valkeyEvents.on('cache:delete', onDelete)
  try {
    return { result: await write(), evicted }
  } finally {
    valkeyEvents.off('cache:delete', onDelete)
  }
}
