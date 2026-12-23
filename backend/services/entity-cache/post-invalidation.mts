import { ValkeyCache } from '@data-stores/valkey/cache'
import { caches } from './caches.mts'
import { getPostCacheKeys } from './keys.mts'

type DeleteCacheGroups = (
  groups: Parameters<typeof ValkeyCache.deleteFromCaches>[0],
) => Promise<void>

/** Bind the canonical bounded deletion operation; each invocation owns its reporting state. */
export function createPostCacheInvalidator(deleteCacheGroups: DeleteCacheGroups) {
  return (...keys: unknown[]): Promise<void> => invalidateKeys(keys)

  async function invalidateKeys(keys: unknown[]): Promise<void> {
    const postKeys = await getPostCacheKeys(...keys)
    await deleteKeys(postKeys)
  }

  async function deleteKeys(postKeys: Awaited<ReturnType<typeof getPostCacheKeys>>): Promise<void> {
    await deleteCacheGroups([
      { cache: caches.posts, keys: postKeys },
      { cache: caches.experience_series_membership, keys: postKeys },
      { cache: caches.post_provenance, keys: postKeys },
      { cache: caches.post_hacker_news_urls, keys: postKeys },
    ])
  }
}
