import { valkeyEvents, type ValkeyCache } from 'valkyries'
import { captureScopedTestQueries } from './query-capture.mts'
import { waitForRealGlideEvent } from './real-glide-terminal-deadline.mts'

/**
 * Runs a read that misses, then joins the Valkey write that stores it. The read does not await that
 * write, so an immediate second read can miss too.
 */
export async function fillValkeyCache(
  cache: ValkeyCache,
  key: string,
  read: () => PromiseLike<unknown>,
): Promise<void> {
  await joinValkeyWrite(cache, key, async () => {
    await read()
    return true
  })
}

/**
 * Leaves the key cached when an earlier read's unawaited fill may already have landed: only a read
 * that ran a statement has a write to join.
 */
export async function ensureValkeyCached(
  cache: ValkeyCache,
  key: string,
  read: () => Promise<unknown>,
): Promise<void> {
  await joinValkeyWrite(cache, key, async () => (await captureScopedTestQueries(read)).length > 0)
}

async function joinValkeyWrite(
  cache: ValkeyCache,
  key: string,
  readWroteEntry: () => Promise<boolean>,
): Promise<void> {
  const [serializedKey] = cache.getPhysicalCacheKeys([key]).serializedKeys
  if (!serializedKey) throw new Error('Expected a cache key')
  const stored = Promise.withResolvers<void>()
  const onSet = (event: { cacheName: string; keys: string[] }) => {
    if (event.cacheName === cache.prefix && event.keys.includes(serializedKey)) stored.resolve()
  }
  valkeyEvents.on('cache:set', onSet)
  try {
    if (await readWroteEntry()) await waitForRealGlideEvent(stored.promise, 'cache:set event')
  } finally {
    valkeyEvents.off('cache:set', onSet)
  }
}
