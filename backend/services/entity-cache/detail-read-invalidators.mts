import { deleteFromCachesInChunks, wrap } from './cache-deletion.mts'
import { caches } from './caches.mts'

/**
 * Evicts list rows and fails when it cannot. A list writer runs this before its change commits, so
 * a list is never made private or removed while a shared entry might still show it: the eviction
 * blocks refills for a while, and a failed eviction fails the write.
 */
export async function evictUserListsStrict(...listIds: string[]): Promise<void> {
  await deleteFromCachesInChunks([{ cache: caches.user_lists, keys: listIds }])
}

/** Evictions for the single-entity read entries, spread into `invalidate`. */
export const detailReadInvalidators = {
  fediverse_instances: wrap(async (...topicIds: string[]) => {
    await deleteFromCachesInChunks([{ cache: caches.fediverse_instances, keys: topicIds }])
  }),
  user_lists: wrap(evictUserListsStrict),
}
