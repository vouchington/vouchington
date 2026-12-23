import { onTestFinished, vi } from 'vitest'
import { ValkeyCache } from '../data-stores/valkey/cache.mts'
import { caches } from '../services/entity-cache/caches.mts'
import { primeValkeyCache } from './prime-valkey-cache.mts'

export function primeUserListCache(listId: string, read: (listId: string) => Promise<unknown>) {
  return primeValkeyCache(caches.user_lists, listId, () => read(listId))
}

/** Runs `handle` in place of the first eviction of this list's entry; later ones run as usual. */
function interceptFirstListEviction(
  listId: string,
  handle: (evict: () => Promise<number>) => Promise<number>,
) {
  const { deleteFromCaches } = ValkeyCache
  let intercepted = false
  const spy = vi.spyOn(ValkeyCache, 'deleteFromCaches').mockImplementation(groups => {
    const isListEviction = groups.some(
      group => group.cache.prefix === caches.user_lists.prefix && group.keys.includes(listId),
    )
    if (intercepted || !isListEviction) return deleteFromCaches.call(ValkeyCache, groups)
    intercepted = true
    return handle(() => deleteFromCaches.call(ValkeyCache, groups))
  })
  onTestFinished(() => spy.mockRestore())
}

/** The first eviction of this list fails, as when Valkey cannot take the delete. */
export function failNextListEviction(listId: string) {
  interceptFirstListEviction(listId, () => Promise.reject(new Error('Valkey is unavailable')))
}

/**
 * Caches the old row again right after the first eviction, before the writer commits, as a fill
 * would if the commit came after the refill block expired.
 */
export function refillAfterFirstListEviction(
  listId: string,
  read: (listId: string) => Promise<unknown>,
) {
  interceptFirstListEviction(listId, async evict => {
    const deleted = await evict()
    await primeUserListCache(listId, read)
    return deleted
  })
}
