import { caches } from './caches.mts'
import { deleteFromCachesInChunks } from './cache-deletion.mts'
export type ExactPublicationCacheKeys = {
  postIds: readonly string[]
  postSlugs: readonly string[]
  userKeys: readonly string[]
  communityKeys: readonly string[]
  rssFeedIds: readonly string[]
  rssFeedItemIds: readonly string[]
  topicKeys: readonly string[]
}

/** Deletes precisely captured and paged-live keys; no cache resolver performs a broad SQL scan. */
export async function invalidateExactPublicationCacheKeys(
  keys: ExactPublicationCacheKeys,
): Promise<void> {
  const posts = new Set<string>([...keys.postIds, ...keys.postSlugs])
  const users = new Set<string>(keys.userKeys)
  const rssFeeds = new Set<string>(keys.rssFeedIds)
  const communityKeys = [...new Set(keys.communityKeys)]
  const topics = new Set<string>(keys.topicKeys)
  const postKeys = [...posts]
  const userKeys = [...users]
  const topicKeys = [...topics]
  const feedKeys = [...rssFeeds]
  const itemKeys = [...new Set(keys.rssFeedItemIds)]
  await deleteFromCachesInChunks([
    { cache: caches.posts, keys: postKeys },
    { cache: caches.experience_series_membership, keys: postKeys },
    { cache: caches.post_provenance, keys: postKeys },
    { cache: caches.post_metrics, keys: postKeys },
    { cache: caches.community_metrics, keys: communityKeys },
    { cache: caches.users_private, keys: userKeys },
    { cache: caches.users_public, keys: userKeys },
    { cache: caches.user_metrics, keys: userKeys },
    { cache: caches.user_metrics_owner, keys: userKeys },
    { cache: caches.topics, keys: topicKeys },
    { cache: caches.topic_provenance, keys: topicKeys },
    { cache: caches.topics_with_redirect, keys: topicKeys },
    { cache: caches.topic_metrics, keys: topicKeys },
    { cache: caches.rss_feeds, keys: feedKeys },
    { cache: caches.rss_feed_provenance, keys: feedKeys },
    { cache: caches.rss_feed_items, keys: itemKeys },
  ])
}
