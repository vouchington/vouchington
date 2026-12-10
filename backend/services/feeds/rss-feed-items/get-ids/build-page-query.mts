import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedOptions, RssFeedItemFeedType } from '../../types.mts'
import { appendPersonalizedExclusionCTEs } from './personalized-exclusions.mts'
import { appendRssFeedItemEligibilityFilters } from './eligibility-filters.mts'
import { appendFollowMembershipFilter } from './follow-membership.mts'
import { buildFollowedItemLinks } from './followed-item-links.mts'

export type FeedPageQueryOptions = {
  communityId?: string
  currentUserId?: string
  currentUserIsAdministrator: boolean
  feedType: RssFeedItemFeedType
  filters: RssFeedItemFeedOptions
  cutoffDate: Date
  itemCutoffId: string
  cursorSortAt?: string
  cursorId?: string
  safeLimit: number
  minScoreFollowRssFeeds: number
  minScoreFollowTopics: number
  includeDirectItems: boolean
  includeSharedItems: boolean
}

// Use keyed item lookups only when the follow indexes expose a small week of links.
const FOLLOW_WALK_LINK_THRESHOLD = 100

/** One statement: canonical item walk plus the recipient-indexed share delivery arm. */
export function buildRssFeedItemPageQuery(options: FeedPageQueryOptions): SQLStatement {
  const { cutoffDate, itemCutoffId, cursorSortAt, cursorId, safeLimit } = options
  const query = appendPersonalizedExclusionCTEs(sql``, options.currentUserId, options.communityId)
  if (options.includeDirectItems && options.currentUserId && !options.communityId) {
    const probeLimit = FOLLOW_WALK_LINK_THRESHOLD + 1
    // Inspect only enough association rows to choose the cheaper walk. Both walks query
    // the full eligible range before applying the ordinary page limit.
    query
      .append(sql`, follow_walk AS (
      SELECT CASE WHEN has_proxy_follow THEN FALSE ELSE (
        SELECT count(*) <= ${FOLLOW_WALK_LINK_THRESHOLD}
        FROM (`)
      .append(buildFollowedItemLinks(options.feedType, itemCutoffId, probeLimit)).append(sql`
          LIMIT ${probeLimit}
        ) recent_links
      ) END AS use_follow_links
      FROM viewer_scope
    ), direct_deliveries AS (
      (`)
    appendDirectDeliveries(query, options, sql` AND NOT (SELECT use_follow_links FROM follow_walk)`)
    query.append(sql`) UNION ALL (`)
    appendDirectDeliveries(
      query,
      options,
      sql` AND (SELECT use_follow_links FROM follow_walk)
        AND feed_item.id IN (`
        .append(buildFollowedItemLinks(options.feedType, itemCutoffId))
        .append(sql`)`),
    )
    query.append(sql`)`)
  } else {
    query.append(sql`, direct_deliveries AS (`)
    appendDirectDeliveries(query, options)
  }
  query.append(sql`
  ), shared_deliveries AS (
    SELECT share.id AS result_id, rss_feed_items.id AS entity_id,
      rss_feed_items.published_at, share.sort_at, rss_feed_items.story_id,
      'share'::text AS delivery_type, share.shared_by_id,
      share.created_at AS shared_at
    FROM rss_feed_item_feed_shares share
    JOIN rss_feed_items ON rss_feed_items.id = share.rss_feed_item_id
    WHERE ${options.includeSharedItems}
      AND share.recipient_user_id = ${options.currentUserId ?? '00000000-0000-0000-0000-000000000000'}
      AND share.sort_at >= ${cutoffDate}
      AND rss_feed_items.published_at >= ${cutoffDate}
      AND rss_feed_items.id >= ${itemCutoffId}::uuid
      AND NOT EXISTS (SELECT 1 FROM excluded_users excluded
        WHERE excluded.user_id = share.shared_by_id)`)
  if (cursorSortAt && cursorId)
    query.append(sql` AND (share.sort_at, share.id)
      < (${cursorSortAt}::timestamptz, ${cursorId}::uuid)`)
  query.append(sql` AND `)
  appendCandidatePredicate(query, sql`rss_feed_items`, options, false)
  query.append(sql`
    ORDER BY share.sort_at DESC, share.id DESC
    LIMIT ${safeLimit + 1}
  ), combined_deliveries AS (
    SELECT * FROM direct_deliveries UNION ALL SELECT * FROM shared_deliveries
  )
  SELECT result_id, entity_id, published_at, story_id, delivery_type,
    shared_by_id, shared_at,
    to_char(sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_sort_at
  FROM combined_deliveries
  ORDER BY sort_at DESC, result_id DESC
  LIMIT ${safeLimit + 1}`)
  return query
}

function appendDirectDeliveries(
  query: SQLStatement,
  options: FeedPageQueryOptions,
  strategy?: SQLStatement,
): void {
  const { cutoffDate, itemCutoffId, cursorSortAt, cursorId, safeLimit } = options
  query.append(sql`
    SELECT feed_item.id AS result_id,
      feed_item.id AS entity_id,
      feed_item.published_at, feed_item.published_at AS sort_at,
      feed_item.story_id, 'direct'::text AS delivery_type,
      NULL::uuid AS shared_by_id, NULL::timestamptz AS shared_at
    FROM rss_feed_items feed_item
    WHERE ${options.includeDirectItems}
      AND feed_item.published_at >= ${cutoffDate}
      AND feed_item.id >= ${itemCutoffId}::uuid`)
  if (strategy) query.append(strategy)
  if (cursorSortAt && cursorId)
    query.append(sql` AND (feed_item.published_at, feed_item.id)
      < (${cursorSortAt}::timestamptz, ${cursorId}::uuid)`)
  query.append(sql` AND `)
  appendCandidatePredicate(query, sql`feed_item`, options, true)
  // A newer eligible story member suppresses this row even when the newer
  // member is above the delivery cursor. The story index serves this probe.
  query.append(sql` AND (feed_item.story_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM rss_feed_items feed_story_member
    WHERE feed_story_member.story_id = feed_item.story_id
      AND (feed_story_member.published_at, feed_story_member.id)
        > (feed_item.published_at, feed_item.id)
      AND feed_story_member.published_at >= ${cutoffDate}
      AND feed_story_member.id >= ${itemCutoffId}::uuid
      AND `)
  appendCandidatePredicate(query, sql`feed_story_member`, options, true)
  query.append(sql`
  ))
    ORDER BY feed_item.published_at DESC, feed_item.id DESC
    LIMIT ${safeLimit + 1}`)
}

export function appendCandidatePredicate(
  query: SQLStatement,
  item: SQLStatement,
  options: FeedPageQueryOptions,
  requireFollow: boolean,
): void {
  query.append(sql`(`)
  appendRssFeedItemEligibilityFilters(query, {
    currentUserId: options.currentUserId,
    currentUserIsAdministrator: options.currentUserIsAdministrator,
    hasRelatedPosts: options.filters.has_related_posts,
    hasHackerNewsReferences: options.filters.has_hacker_news_references,
    mediaTypes: options.filters.media_types ?? [],
    textSearchQuery: options.filters.text_search_query,
    topicIds: options.filters.topic_ids,
    hashtagTopicIds: options.filters.hashtag_topic_ids,
    hashtagAliasIds: options.filters.hashtag_alias_ids,
    hasUnknownHashtag: options.filters.has_unknown_hashtag,
    rssFeedItemId: sql``.append(item).append(sql`.id`),
    rssFeedItemUrlId: sql``.append(item).append(sql`.url_id`),
    rssFeedItemTable: item,
  })
  if (requireFollow)
    appendFollowMembershipFilter(
      query,
      sql``.append(item).append(sql`.id`),
      sql``.append(item).append(sql`.votes_score_net`),
      options.feedType,
      options.minScoreFollowRssFeeds,
      options.minScoreFollowTopics,
    )
  query.append(sql`)`)
}
