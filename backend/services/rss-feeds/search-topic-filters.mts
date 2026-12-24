import sql from 'sql-template-strings'
import type { SearchRssFeedsOptions } from './types.mts'

type TopicOptions = Pick<
  SearchRssFeedsOptions,
  'topic_id' | 'topic_ids' | 'topic_match' | 'include_descendants'
>

/**
 * Filters for the requested topics. With descendants, matching any topic is not a filter: the
 * search then starts from the topic_descendants CTE, which `usesAnyDescendantTopics` reports.
 */
export function feedTopicFilters({
  topic_id,
  topic_ids = [],
  topic_match = 'any',
  include_descendants = false,
}: TopicOptions) {
  const topicIds = Array.from(new Set([...(topic_id ? [topic_id] : []), ...topic_ids]))
  const matchesAll = topicIds.length > 1 && (Boolean(topic_id) || topic_match === 'all')
  const filters: ReturnType<typeof sql>[] = []

  if (include_descendants) {
    if (matchesAll) {
      for (const topicId of topicIds) {
        filters.push(sql`EXISTS (
        SELECT 1 FROM topic_descendants
        WHERE topic_descendants.root_post_id = ${topicId}
          AND topic_descendants.topic_id = rss_feeds.topic_id
      )`)
      }
    }
  } else if (matchesAll) {
    // A feed has one topic, so it cannot match several.
    filters.push(sql`FALSE`)
  } else if (topicIds.length === 1) {
    filters.push(sql`rss_feeds.topic_id = ${topicIds[0]}`)
  } else if (topicIds.length > 1) {
    filters.push(sql`rss_feeds.topic_id = ANY(${topicIds})`)
  }

  const includesDescendants = include_descendants && topicIds.length > 0
  return {
    topicIds,
    filters,
    includesDescendants,
    usesAnyDescendantTopics: includesDescendants && !matchesAll,
  }
}
