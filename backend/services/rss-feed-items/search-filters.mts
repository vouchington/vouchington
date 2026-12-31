import { rssMediaFilter } from './media-filter.mts'
import { areHackerNewsReferencesVisible } from '@services/urls/hacker-news-visibility-config'
import sql, { type SQLStatement } from 'sql-template-strings'
import { getRssFeedItemSearchCursor } from './search-cursor.mts'
import {
  buildRssFeedItemHasHackerNewsReferences,
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from '@modules/feed-query-builders'
import {
  feedIsEnabledAndDiscoverableSql,
  itemHasDiscoverableSourceSql,
} from '@modules/feed-query-builders/discoverability-sql'
import type { SearchRssFeedItemsOptions } from './search-types.mts'
import {
  buildCategoryTopicFilter,
  pastedNewsFilter,
  buildFeedOwnerTopicFilter,
  buildHashtagTopicFilter,
} from './search-filter-sql.mts'

function buildHasRelatedPostsFilter(currentUserId?: string, isAdministrator = false): SQLStatement {
  const eligibility = currentUserId
    ? buildViewerPostDiscoveryEligibilityFilter('posts', 'root_post', {
        currentUserId,
        isAdministrator,
      })
    : buildPublicPostEligibilityFilter('posts', 'root_post')
  return sql`(
    EXISTS (
      SELECT 1
      FROM "relation__post__related__url" rel
      JOIN posts ON posts.id = rel.subject_id
      JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
      WHERE rel.object_id = rss_feed_items.url_id
        AND rel.deleted_at IS NULL
        AND rel.votes_score_net > 0
        AND `
    .append(eligibility)
    .append(sql`
    ) OR EXISTS (
      SELECT 1
      FROM posts
      JOIN posts root_post ON root_post.id = COALESCE(posts.root_post_id, posts.id)
      WHERE posts.post_type = 'link'
        AND posts.url_id = rss_feed_items.url_id
        AND `)
    .append(eligibility).append(sql`
    )
  )`)
}

function buildRssFeedScopeFilter(
  feedIds: readonly string[],
  mode: 'recency' | 'semantic' | 'unread',
): SQLStatement {
  const visibility = feedIsEnabledAndDiscoverableSql('rf')
  if (mode === 'semantic' && feedIds.length === 1) {
    const feedId = feedIds[0]
    // Read visibility once by feed ID, then use that feed's source keys to drive item scoring.
    return sql`rss_feed_items.id = ANY(ARRAY(
      SELECT rfis.rss_feed_item_id
      FROM rss_feed_item_sources rfis
      WHERE rfis.rss_feed_id = ${feedId}::uuid
        AND (
          SELECT rf.deleted_at IS NULL AND `.append(visibility).append(sql`
          FROM rss_feeds rf
          WHERE rf.id = ${feedId}::uuid
        )
    ))`)
  }

  const feedKey =
    feedIds.length === 1
      ? sql`rfis.rss_feed_id = ${feedIds[0]}::uuid`
      : sql`rfis.rss_feed_id = ANY(${feedIds})`
  return sql`EXISTS (
    SELECT 1
    FROM rss_feed_item_sources rfis
    JOIN rss_feeds rf ON rf.id = rfis.rss_feed_id
    WHERE rfis.rss_feed_item_id = rss_feed_items.id
      AND `
    .append(feedKey)
    .append(sql`
      AND rf.deleted_at IS NULL
      AND `)
    .append(visibility).append(sql`
  )`)
}

export function buildRssFeedItemFilters(
  options: SearchRssFeedItemsOptions,
  mode: 'recency' | 'semantic' = 'recency',
): SQLStatement[] {
  const { filters, discovery } = buildRssSearchWindowFilters(options, mode)
  return [...filters, ...discovery]
}

/** Source visibility can be checked after marking a bounded window, before it yields any items. */
export function buildRssSearchWindowFilters(
  options: SearchRssFeedItemsOptions,
  mode: 'recency' | 'semantic' | 'unread',
) {
  const {
    after,
    rss_feed_ids = [],
    topic_ids = [],
    category_topic_ids = [],
    hashtag_topic_ids = [],
    hashtag_alias_ids = [],
    story_id,
    has_related_posts,
    has_hacker_news_references,
    media_types = [],
    text_search_query,
    read,
    currentUserId,
    isAdministrator = false,
  } = options
  const filters: SQLStatement[] = []

  if (options.pasted_url_id) filters.push(pastedNewsFilter(options.pasted_url_id))
  if (text_search_query?.trim()) {
    filters.push(
      sql`rss_feed_items.search_vector @@ websearch_to_tsquery('voucha_english', ${text_search_query.trim()})`,
    )
  }

  if (rss_feed_ids.length > 0) filters.push(buildRssFeedScopeFilter(rss_feed_ids, mode))
  if (topic_ids.length > 0) filters.push(buildFeedOwnerTopicFilter(topic_ids))
  if (category_topic_ids.length > 0) {
    filters.push(buildCategoryTopicFilter(category_topic_ids))
  }
  for (const hashtagTopicId of hashtag_topic_ids) {
    const feedOwner = buildFeedOwnerTopicFilter([hashtagTopicId])
    const category = buildHashtagTopicFilter(hashtagTopicId)
    const union = sql`(`
    union.append(feedOwner)
    union.append(sql` OR `)
    union.append(category)
    union.append(sql`)`)
    filters.push(union)
  }
  for (const aliasId of hashtag_alias_ids) {
    filters.push(sql`EXISTS (
      SELECT 1 FROM relation__rss_feed_item__category__topic_alias relation
      WHERE relation.subject_id = rss_feed_items.id
        AND relation.object_id = ${aliasId}
        AND relation.deleted_at IS NULL
        AND relation.votes_score_net > 0
    )`)
  }

  if (story_id) {
    filters.push(sql`rss_feed_items.story_id = ${story_id}`)
  }

  if (has_related_posts === true) {
    filters.push(buildHasRelatedPostsFilter(currentUserId, isAdministrator))
  } else if (has_related_posts === false) {
    const related = buildHasRelatedPostsFilter(currentUserId, isAdministrator)
    filters.push(sql`NOT `.append(related))
  }

  if (areHackerNewsReferencesVisible() && has_hacker_news_references !== undefined) {
    const references = buildRssFeedItemHasHackerNewsReferences()
    filters.push(has_hacker_news_references ? references : sql`NOT `.append(references))
  }

  if (media_types.length) filters.push(rssMediaFilter(sql`rss_feed_items`, media_types))

  if (read !== undefined && currentUserId) {
    const markedRead = sql`(SELECT EXISTS (
      SELECT 1 FROM relation__user__read__rss_feed_item
      WHERE subject_id = ${currentUserId}::uuid AND object_id = rss_feed_items.id
        AND deleted_at IS NULL
    ))`
    filters.push(read ? markedRead : sql`NOT `.append(markedRead))
  }

  if (after) {
    const cursor = getRssFeedItemSearchCursor(options)!
    filters.push(
      sql`(rss_feed_items.published_at, rss_feed_items.id) < (${cursor.timestamp}::timestamptz, ${cursor.id}::uuid)`,
    )
  }
  filters.push(sql`rss_feed_items.deleted_at IS NULL`)
  const discovery: SQLStatement[] = []
  if (rss_feed_ids.length === 0 && topic_ids.length === 0) {
    const discoverable = itemHasDiscoverableSourceSql('rss_feed_items.id')
    // Semantic scans and unread windows probe sources only for surviving candidates.
    discovery.push(
      mode !== 'recency' ? sql`(SELECT `.append(discoverable).append(sql`)`) : discoverable,
    )
  }
  return { filters, discovery }
}
