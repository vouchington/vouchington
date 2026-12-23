import type { ValkeyCache } from 'valkyries'
import { caches } from '../services/entity-cache/caches.mts'
import { ensureValkeyCached } from './valkey-cache-fill.mts'

/** An eviction leaves a marker that refuses refills for a while; drop it, then cache the read. */
export async function primeValkeyCache(
  cache: ValkeyCache,
  key: string,
  read: () => Promise<unknown>,
): Promise<void> {
  await caches.users_private.getClient().del([`cache:${cache.prefix}:invalidation:{${key}}`])
  await ensureValkeyCached(cache, key, read)
}
