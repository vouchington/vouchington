import { caches } from './caches.mts'
import { write } from '@data-stores/psql'
import { isUUID } from '@modules/utils'

// Resolve after commit on the primary. A replica could miss a newly assigned feed.
// idx_rss_feeds__topic_id__unique guarantees at most one live feed per topic.
export async function getTopicFeedIds(topicKeys: readonly string[]) {
  const ids = [...new Set(topicKeys.filter(isUUID))]
  if (ids.length === 0) return []
  const { rows } = await write<{ id: string }>(
    `/* getTopicFeedIds */
    SELECT id FROM rss_feeds
    WHERE topic_id = ANY($1::uuid[]) AND deleted_at IS NULL
    LIMIT $2`,
    [ids, ids.length],
  )
  return rows.map(row => row.id)
}

export async function topicCacheGroups(topicKeys: string[]) {
  const feedIds = await getTopicFeedIds(topicKeys)
  return [
    { cache: caches.rss_feeds, keys: feedIds },
    { cache: caches.topics, keys: topicKeys },
    { cache: caches.topic_provenance, keys: topicKeys },
    { cache: caches.topics_with_redirect, keys: topicKeys },
  ]
}
