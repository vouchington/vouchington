import { getEntityCacheWorkLimit } from './work-limits.mts'
import {
  getUserCacheKeys,
  getTopicCacheKeys,
  getCommunityCacheKeys,
  getPostCacheKeys,
  getElectionCacheKeys,
  getRssFeedItemCacheKeys,
  getRssFeedCacheKeys,
  getUrlCacheKeys,
  getUrlHostnameCacheKeys,
  getCacheKeys,
} from './keys.mts'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { retrySaturationError } from 'valkyries'
import { caches } from './caches.mts'
import { getOwnedCommunityCacheKeys } from './owned-community-keys.mts'
import onError from '@modules/on-error'
import type { EntityRelationElectionCacheKey } from './entity-relation-election-key.mts'
import { createPostCacheInvalidator } from './post-invalidation.mts'
type InvalidateFunction<Keys extends unknown[] = unknown[]> = (...keys: Keys) => Promise<void>
type CacheDeleteGroups = Parameters<typeof ValkeyCache.deleteFromCaches>[0]

/** Strict post-commit observers retain raw failures; best-effort callers use the same operation. */
export const startPostCacheInvalidation = createPostCacheInvalidator(deleteFromCachesInChunks)

export const invalidate = {
  users: wrap(async (...keys: unknown[]) => invalidateUserCaches(keys, false)),
  usersWithMetrics: wrap(async (...keys: unknown[]) => invalidateUserCaches(keys, true)),
  topics: wrap(async (...keys: unknown[]) => invalidateTopicCaches(keys, false)),
  topicsWithMetrics: wrap(async (...keys: unknown[]) => invalidateTopicCaches(keys, true)),
  topic_metrics: wrap(async (...keys: unknown[]): Promise<void> => {
    const topicKeys = await getTopicCacheKeys(...keys)
    await caches.topic_metrics.invalidateCacheGetByAny(...topicKeys)
  }),
  topic_elections: wrap(async (...keys: unknown[]): Promise<void> => {
    const topicKeys = await getTopicCacheKeys(...keys)
    await caches.topic_elections.invalidateCacheGetByAny(...topicKeys)
  }),
  agent_moderation_elections: wrap(async (...keys: unknown[]): Promise<void> => {
    const electionKeys = await getElectionCacheKeys(...keys)
    await caches.agent_moderation_elections.invalidateCacheGetByAny(...electionKeys)
  }),
  // Election identity is the concrete relation table plus id; a bare UUID could evict another
  // relation family's cached election, so callers pass relation-table-qualified keys.
  entity_relation_elections: wrap(async (...keys: EntityRelationElectionCacheKey[]) => {
    await deleteFromCachesInChunks([{ cache: caches.entity_relation_elections, keys }])
  }),
  community_list_item_counts: wrap(async (...ids: string[]) => {
    await deleteFromCachesInChunks([{ cache: caches.community_list_item_counts, keys: ids }])
  }),
  // Pass every identity the write touched (id, previous slug, new slug) after the commit; no read.
  communities: wrap(async (...keys: unknown[]): Promise<void> => {
    const { ids, slugs } = getCacheKeys(keys)
    await deleteFromCachesInChunks([
      { cache: caches.communities, keys: [...ids, ...slugs] },
      { cache: caches.community_provenance, keys: [...ids, ...slugs] },
    ])
  }),
  // For writers that know only the id: resolves the current slug on the primary first.
  communitiesById: wrap(async (...keys: unknown[]): Promise<void> => {
    const communityKeys = await getCommunityCacheKeys(...keys)
    await deleteFromCachesInChunks([
      { cache: caches.communities, keys: communityKeys },
      { cache: caches.community_provenance, keys: communityKeys },
    ])
  }),
  // A cached community embeds its owner's username; evict them after the owner is renamed.
  communitiesOwnedBy: wrap(async (ownerId: string): Promise<void> => {
    const communityKeys = await getOwnedCommunityCacheKeys(ownerId)
    await deleteFromCachesInChunks([
      { cache: caches.communities, keys: communityKeys },
      { cache: caches.community_provenance, keys: communityKeys },
    ])
  }),
  posts: async (...keys: unknown[]): Promise<void> => {
    try {
      await startPostCacheInvalidation(...keys)
    } catch (err) {
      onError(err as Error)
    }
  },
  post_metrics: wrap(async (...keys: unknown[]): Promise<void> => {
    const postKeys = await getPostCacheKeys(...keys)
    await caches.post_metrics.invalidateCacheGetByAny(...postKeys)
  }),
  post_elections: wrap(async (...keys: unknown[]): Promise<void> => {
    const postKeys = await getPostCacheKeys(...keys)
    await caches.post_elections.invalidateCacheGetByAny(...postKeys)
  }),
  user_metrics: wrap(async (...keys: unknown[]): Promise<void> => {
    const userKeys = await getUserCacheKeys(...keys)
    await deleteFromCachesInChunks([
      { cache: caches.user_metrics, keys: userKeys },
      { cache: caches.user_metrics_owner, keys: userKeys },
    ])
  }),
  /** Evict private totals by ID without putting a marker on the shared counts. */
  owner_user_metrics: wrap(async (...userIds: string[]): Promise<void> => {
    await deleteFromCachesInChunks([
      { cache: caches.user_metrics_owner, keys: [...new Set(userIds)] },
    ])
  }),
  /** Both profile entries by ID, without looking up usernames on the write path. */
  profile_metrics_by_id: wrap(async (...userIds: string[]): Promise<void> => {
    await deleteFromCachesInChunks([
      { cache: caches.user_metrics, keys: [...new Set(userIds)] },
      { cache: caches.user_metrics_owner, keys: [...new Set(userIds)] },
    ])
  }),
  // rss_feed_items bloom filter is populated in services/rss-feed-items/upsert.mts at write time.
  rss_feed_items: wrap(async (...keys: unknown[]): Promise<void> => {
    const rssFeedItemKeys = await getRssFeedItemCacheKeys(...keys)
    const invalidation = caches.rss_feed_items.invalidateCacheGetByAny(...rssFeedItemKeys)
    await invalidation
  }),
  rss_feed_item_elections: wrap(async (...keys: unknown[]): Promise<void> => {
    const rssFeedItemKeys = await getRssFeedItemCacheKeys(...keys)
    await caches.rss_feed_item_elections.invalidateCacheGetByAny(...rssFeedItemKeys)
  }),
  rss_feeds: wrap(async (...keys: unknown[]): Promise<void> => {
    const rssFeedKeys = await getRssFeedCacheKeys(...keys)
    await deleteFromCachesInChunks([
      { cache: caches.rss_feeds, keys: rssFeedKeys },
      { cache: caches.rss_feed_provenance, keys: rssFeedKeys },
    ])
  }),
  urls: wrap(async (...keys: unknown[]): Promise<void> => {
    const urlKeys = await getUrlCacheKeys(...keys)
    await deleteFromCachesInChunks([{ cache: caches.urls, keys: urlKeys }])
  }),
  url_hostnames: wrap(async (...keys: unknown[]): Promise<void> => {
    const urlHostnameKeys = await getUrlHostnameCacheKeys(...keys)
    const invalidation = caches.url_hostnames.invalidateCacheGetByAny(...urlHostnameKeys)
    await invalidation
  }),
  hostname_elections: wrap(async (...keys: unknown[]): Promise<void> => {
    const urlHostnameKeys = await getUrlHostnameCacheKeys(...keys)
    await caches.hostname_elections.invalidateCacheGetByAny(...urlHostnameKeys)
  }),
}

async function invalidateUserCaches(keys: unknown[], includeMetrics: boolean): Promise<void> {
  const userKeys = await getUserCacheKeys(...keys)
  const invalidation = deleteFromCachesInChunks([
    { cache: caches.markdown_admin, keys: userKeys },
    { cache: caches.users_private, keys: userKeys },
    { cache: caches.users_public, keys: userKeys },
    ...(includeMetrics
      ? [
          { cache: caches.user_metrics, keys: userKeys },
          { cache: caches.user_metrics_owner, keys: userKeys },
        ]
      : []),
  ])
  await invalidation
}

async function invalidateTopicCaches(keys: unknown[], includeMetrics: boolean): Promise<void> {
  // Resolve aliases and merged source identities after the mutation, once for all affected caches.
  const topicKeys = await getTopicCacheKeys(...keys)
  const invalidation = deleteFromCachesInChunks([
    { cache: caches.topics, keys: topicKeys },
    { cache: caches.topic_provenance, keys: topicKeys },
    { cache: caches.topics_with_redirect, keys: topicKeys },
    ...(includeMetrics
      ? [
          { cache: caches.topic_metrics, keys: topicKeys },
          { cache: caches.topic_elections, keys: topicKeys },
        ]
      : []),
  ])
  await invalidation
}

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

function wrap<Keys extends unknown[]>(fn: InvalidateFunction<Keys>): InvalidateFunction<Keys> {
  return async (...keys) => {
    try {
      await fn(...keys)
    } catch (err) {
      onError(err as Error)
    }
  }
}
