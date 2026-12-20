import { rssMediaFilter } from '@services/rss-feed-items/media-filter'
import { areHackerNewsReferencesVisible } from '@services/urls/hacker-news-visibility-config'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedOptions } from '../../types.mts'
import { appendRelatedPostsFilter } from '../query-utils.mts'
import { appendRssFeedItemHashtagFilters } from './hashtag-filters.mts'
import { buildItemSourceTopicMatch } from './item-membership.mts'
import {
  buildRssFeedItemSourceMuteFilter,
  appendRssFeedItemViewerEligibilityFilters,
} from './viewer-eligibility.mts'

type RssFeedItemRelatedFilters = {
  currentUserId?: string
  currentUserIsAdministrator: boolean
  hasRelatedPosts: boolean | undefined
  topicIds: RssFeedItemFeedOptions['topic_ids']
  hashtagTopicIds: RssFeedItemFeedOptions['hashtag_topic_ids']
  hashtagAliasIds: RssFeedItemFeedOptions['hashtag_alias_ids']
  hasUnknownHashtag: RssFeedItemFeedOptions['has_unknown_hashtag']
  rssFeedItemId?: SQLStatement
  rssFeedItemUrlId?: SQLStatement
}

export function appendRssFeedItemEligibilityFilters(
  query: SQLStatement,
  {
    hasHackerNewsReferences,
    mediaTypes,
    textSearchQuery,
    rssFeedItemTable = sql`rss_feed_items`,
    ...relatedFilters
  }: RssFeedItemRelatedFilters & {
    hasHackerNewsReferences?: boolean
    mediaTypes: NonNullable<RssFeedItemFeedOptions['media_types']>
    textSearchQuery: RssFeedItemFeedOptions['text_search_query']
    rssFeedItemTable?: SQLStatement
  },
): void {
  appendRssFeedItemLocalFilters(query, rssFeedItemTable, {
    has_hacker_news_references: hasHackerNewsReferences,
    media_types: mediaTypes,
    text_search_query: textSearchQuery,
  })
  query.append(sql` AND `)
  appendRssFeedItemRelatedFilters(query, relatedFilters)
}

export function appendRssFeedItemRelatedFilters(
  query: SQLStatement,
  {
    currentUserId,
    currentUserIsAdministrator,
    hasRelatedPosts,
    topicIds,
    hashtagTopicIds,
    hashtagAliasIds,
    hasUnknownHashtag,
    rssFeedItemId = sql`rss_feed_items.id`,
    rssFeedItemUrlId = sql`rss_feed_items.url_id`,
  }: RssFeedItemRelatedFilters,
): void {
  query.append(sql`
      COALESCE((SELECT TRUE
        FROM rss_feed_item_sources rfis
        JOIN rss_feeds rf ON rf.id = rfis.rss_feed_id
          AND rf.is_enabled = TRUE AND rf.deleted_at IS NULL
        WHERE rfis.rss_feed_item_id = `)
  query.append(rssFeedItemId).append(buildRssFeedItemSourceMuteFilter()).append(sql`
        LIMIT 1), FALSE)
  `)
  appendRssFeedItemViewerEligibilityFilters(query, rssFeedItemId, rssFeedItemUrlId)
  appendRelatedPostsFilter(
    query,
    hasRelatedPosts,
    currentUserId,
    currentUserIsAdministrator,
    rssFeedItemUrlId,
  )

  if (topicIds?.length) {
    query
      .append(sql` AND `)
      .append(buildItemSourceTopicMatch(rssFeedItemId, sql`${topicIds}::uuid[]`))
  }
  appendRssFeedItemHashtagFilters(query, {
    aliasIds: hashtagAliasIds,
    hasUnknownHashtag,
    rssFeedItemId,
    topicIds: hashtagTopicIds,
  })
}

/** Local predicates can reject a delivery before probing its relationships. */
export function appendRssFeedItemLocalFilters(
  query: SQLStatement,
  item: SQLStatement,
  { has_hacker_news_references, media_types, text_search_query }: RssFeedItemFeedOptions,
): void {
  query.append(item).append(sql`.deleted_at IS NULL`)
  if (areHackerNewsReferencesVisible() && has_hacker_news_references !== undefined) {
    query.append(has_hacker_news_references ? sql` AND ` : sql` AND NOT `)
    query.append(item).append(sql`.has_hacker_news_references`)
  }
  if (media_types?.length) {
    query.append(sql` AND `).append(rssMediaFilter(item, media_types))
  }
  if (text_search_query?.trim()) {
    query
      .append(sql` AND `)
      .append(item)
      .append(
        sql`.search_vector @@ websearch_to_tsquery('voucha_english', ${text_search_query.trim()})`,
      )
  }
}
