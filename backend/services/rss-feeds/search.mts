import { getNameWordLimit } from '@services/search-config'
import { withFeedTitle } from '@ts-shared/utils/source-topic-name'
import { nameMatches, nameRank } from '@modules/search-utils/name'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { appendTopicDescendantsCte } from '@services/topics/descendants-sql'
import type { RssFeedRow, SearchRssFeedsOptions } from './types.mts'
import { mutedPublisherTypeFilter, publisherTypeFilter } from './search-publisher-types.mts'
import { feedStateFilters } from './search-state-filters.mts'
import { feedTopicFilters } from './search-topic-filters.mts'
import { trendingRssFeedCandidates } from './search-trending.mts'
export type { SearchRssFeedsOptions }

const DESCENDANT_FEED_COLUMNS =
  'rss_feeds.id, rss_feeds.topic_id, rss_feeds.deleted_at, rss_feeds.feed_type, rss_feeds.is_enabled, rss_feeds.is_discoverable'
const DESCENDANT_FEED_TEXT_SEARCH_COLUMNS = `${DESCENDANT_FEED_COLUMNS}, rss_feeds.title`

function rssFeedCandidates(options: SearchRssFeedsOptions) {
  const {
    hashtag_topic_ids = [],
    publisher_type_id,
    publisher_type_ids = [],
    publisher_type_match = 'any',
    current_user_id,
    is_enabled = true,
    discoverable = null,
    text_search_query,
    limit = 100,
    feed_type,
    category_topic_id,
    cursorId,
    sort,
  } = options
  if (sort === 'trending') {
    return {
      query: trendingRssFeedCandidates(options),
      order: sql` ORDER BY rss_feed_ids.cursor_score DESC, rss_feed_ids.id DESC`,
    }
  }

  const topics = feedTopicFilters(options)
  const filters: ReturnType<typeof sql>[] = [sql`rss_feeds.deleted_at IS NULL`, ...topics.filters]
  let sortBy = sql`rss_feeds.id DESC`
  const effectivePublisherTypeIds = Array.from(
    new Set(publisher_type_id ? [publisher_type_id] : publisher_type_ids),
  )

  for (const hashtagTopicId of new Set(hashtag_topic_ids)) {
    filters.push(sql`rss_feeds.topic_id = ${hashtagTopicId}`)
  }

  if (effectivePublisherTypeIds.length > 0) {
    if (publisher_type_match === 'all' && effectivePublisherTypeIds.length > 1) {
      filters.push(sql`FALSE`)
    } else {
      filters.push(publisherTypeFilter(effectivePublisherTypeIds))
    }
  }

  if (current_user_id) {
    filters.push(mutedPublisherTypeFilter(current_user_id))
  }

  if (feed_type) filters.push(sql`rss_feeds.feed_type = ${feed_type}`)
  if (category_topic_id) {
    filters.push(sql`EXISTS (
      SELECT 1 FROM rss_feed_categories rfc
      WHERE rfc.rss_feed_id = rss_feeds.id AND rfc.topic_id = ${category_topic_id}
    )`)
  }
  if (cursorId) filters.push(sql`rss_feeds.id < ${cursorId}::uuid`)
  filters.push(...feedStateFilters(is_enabled, discoverable))

  const hasTextSearch = text_search_query && typeof text_search_query === 'string'

  const query = sql`/* searchRssFeeds */
    `
  query.append(topics.includesDescendants ? sql`WITH RECURSIVE ` : sql`WITH `)
  if (topics.includesDescendants) {
    // Reuse the bounded request inputs in recursion and membership under generic planning.
    appendTopicDescendantsCte(query, topics.topicIds, { shareRootInputs: true })
  }

  query.append(sql`rss_feed_ids AS MATERIALIZED (SELECT rss_feeds.id, rss_feeds.topic_id`)
  if (hasTextSearch) {
    filters.push(
      nameMatches('rss_feeds.title', text_search_query, getNameWordLimit(), {
        keyed: topics.topicIds.length > 0 && !topics.includesDescendants,
      }),
    )
    query.append(', ').append(nameRank('rss_feeds.title', text_search_query)).append(' AS tier')
    sortBy = sql`tier, rss_feeds.id DESC`
  }
  if (topics.usesAnyDescendantTopics) {
    const descendantFeedColumns = hasTextSearch
      ? DESCENDANT_FEED_TEXT_SEARCH_COLUMNS
      : DESCENDANT_FEED_COLUMNS
    query.append(sql` FROM (
      SELECT DISTINCT topic_id FROM topic_descendants
    ) candidate_topics
    JOIN LATERAL (
      -- Live feeds have a unique topic_id, so this keyed probe returns at most one row.
      SELECT `)
    query.append(descendantFeedColumns)
    query.append(sql` FROM rss_feeds
      WHERE rss_feeds.topic_id = candidate_topics.topic_id
        AND rss_feeds.deleted_at IS NULL
      LIMIT 1
    ) rss_feeds ON TRUE`)
  } else {
    query.append(sql` FROM rss_feeds`)
  }

  if (filters.length > 0) {
    query.append(sql` WHERE `)
    filters.forEach((filter, index) => {
      if (index > 0) query.append(sql` AND `)
      query.append(filter)
    })
  }

  query.append(sql`
      ORDER BY `)
  query.append(sortBy)
  query.append(sql`
      LIMIT ${limit}
    )`)
  return {
    query,
    order: hasTextSearch
      ? sql` ORDER BY rss_feed_ids.tier, rss_feed_ids.id DESC`
      : sql` ORDER BY rss_feed_ids.id DESC`,
  }
}

export async function searchRssFeedRefs(options: SearchRssFeedsOptions) {
  const { query, order } = rssFeedCandidates(options)
  query.append(sql` SELECT rss_feed_ids.id`)
  if (options.sort === 'trending') query.append(sql`, rss_feed_ids.cursor_score`)
  // Keep the same eligibility as view_rss_feeds' inner join to view_embedded_topics.
  query
    .append(sql` FROM rss_feed_ids
    JOIN topics ON topics.id = rss_feed_ids.topic_id
    WHERE topics.deleted_at IS NULL AND topics.merged_into_topic_id IS NULL`)
    .append(order)
  const { rows } = await read<{ id: string; cursor_score?: number }>(query)
  return rows
}

export async function searchRssFeeds(options: SearchRssFeedsOptions = {}) {
  const { query, order } = rssFeedCandidates(options)
  query.append(sql` SELECT view_rss_feeds.*`)
  if (options.sort === 'trending') query.append(sql`, rss_feed_ids.cursor_score`)
  query.append(sql`
    FROM rss_feed_ids
    JOIN LATERAL (
      WITH keyed_feed AS MATERIALIZED (
        SELECT * FROM view_rss_feeds WHERE id = rss_feed_ids.id
      )
      SELECT * FROM keyed_feed
    ) view_rss_feeds ON TRUE
  `)

  query.append(order)

  const { rows } = await read<RssFeedRow & { cursor_score?: number }>(query)
  return rows.map(withFeedTitle)
}
