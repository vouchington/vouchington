import { valkeyEvents, type ValkeyCache } from 'valkyries'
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
  const [serializedKey] = cache.getPhysicalCacheKeys([key]).serializedKeys
  if (!serializedKey) throw new Error('Expected a cache key')
  const stored = Promise.withResolvers<void>()
  const onSet = (event: { cacheName: string; keys: string[] }) => {
    if (event.cacheName === cache.prefix && event.keys.includes(serializedKey)) stored.resolve()
  }
  valkeyEvents.on('cache:set', onSet)
  try {
    await read()
    await waitForRealGlideEvent(stored.promise, 'cache:set event')
  } finally {
    valkeyEvents.off('cache:set', onSet)
  }
}
