import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedOptions, RssFeedItemFeedType } from '../../types.mts'
import { appendPersonalizedExclusionCTEs } from './personalized-exclusions.mts'
import {
  appendRssFeedItemRelatedFilters,
  appendRssFeedItemLocalFilters,
} from './eligibility-filters.mts'
import { appendFollowMembershipFilter } from './follow-membership.mts'
import { buildFollowedItemLinks } from './followed-item-links.mts'
import { rssFeedItemsWorkMaxValues } from '@services/rss-feed-items/work-limits'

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

export type RssFeedItemPageRow = {
  result_id: string
  entity_id: string
  story_id: string | null
  delivery_type: 'direct' | 'share'
  shared_by_id: string | null
  shared_at: Date | null
  cursor_sort_at: string
  reached_scan_cap: boolean
} & ({ matches_filters: true; published_at: Date } | { matches_filters: false; published_at: null })

/** Inspect delivery keys in feed order and preserve the cap row as a continuation marker. */
export function buildRssFeedItemPageQuery(
  options: FeedPageQueryOptions & { inspectedRowCap: number },
): SQLStatement {
  const { cutoffDate, itemCutoffId, safeLimit } = options
  const cap = sql`LEAST(
    ${options.inspectedRowCap}::integer, ${rssFeedItemsWorkMaxValues.feed_inspected_row_cap}::integer
  )`
  const query = appendPersonalizedExclusionCTEs(sql``, options.currentUserId, options.communityId)
  const canUseFollowLinks = options.includeDirectItems && options.currentUserId && !options.communityId
  if (canUseFollowLinks) {
    const probeLimit = FOLLOW_WALK_LINK_THRESHOLD + 1
    // The probe chooses a walk without dropping links from the keyed path.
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
    )`)
  }
  query.append(sql`
  SELECT walk.result_id, walk.entity_id, matched.published_at, matched.story_id, walk.delivery_type,
    walk.shared_by_id, walk.shared_at,
    to_char(walk.sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_sort_at,
    matched.id IS NOT NULL AS matches_filters,
    walk.inspected_position = `)
  query.append(cap).append(sql` AS reached_scan_cap
  FROM (
    SELECT delivery.result_id, delivery.entity_id, delivery.delivery_type, delivery.shared_by_id,
      delivery.shared_at, delivery.sort_at,
      row_number() OVER (ORDER BY delivery.sort_at DESC, delivery.result_id DESC) AS inspected_position
    FROM (`)
  appendDeliveryWalk(query, options, cap, Boolean(canUseFollowLinks))
  query
    .append(sql`
    ) delivery
    ORDER BY delivery.sort_at DESC, delivery.result_id DESC
    LIMIT `)
    .append(cap).append(sql`
  ) walk
  LEFT JOIN LATERAL (
    SELECT rss_feed_items.id, rss_feed_items.published_at, rss_feed_items.story_id
    FROM rss_feed_items
    WHERE rss_feed_items.id = walk.entity_id
      AND rss_feed_items.published_at >= ${cutoffDate}
      AND rss_feed_items.id >= ${itemCutoffId}::uuid
      AND `)
  appendRssFeedItemLocalFilters(query, sql`rss_feed_items`, options.filters)
  // Check the delivery's follow or share edge before probing its remaining eligibility.
  query.append(sql`
    AND CASE WHEN
      CASE WHEN walk.delivery_type = 'share' THEN NOT EXISTS (
      SELECT 1 FROM excluded_users excluded WHERE excluded.user_id = walk.shared_by_id
    ) ELSE (
      true`)
  appendFollowMembershipFilter(
    query,
    sql`rss_feed_items.id`,
    sql`rss_feed_items.votes_score_net`,
    options.feedType,
    options.minScoreFollowRssFeeds,
    options.minScoreFollowTopics,
  )
  query.append(sql`) END THEN (`)
  appendRelatedEligibility(query, sql`rss_feed_items`, options)
  // A newer eligible member suppresses a direct delivery even above the cursor.
  query.append(sql`
      AND (walk.delivery_type = 'share' OR rss_feed_items.story_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM rss_feed_items feed_story_member
        WHERE feed_story_member.story_id = rss_feed_items.story_id
          AND (feed_story_member.published_at, feed_story_member.id) > (rss_feed_items.published_at, rss_feed_items.id)
          AND feed_story_member.published_at >= ${cutoffDate}
          AND feed_story_member.id >= ${itemCutoffId}::uuid
          AND `)
  appendCandidatePredicate(query, sql`feed_story_member`, options, true)
  query.append(sql`
      ))
    ) ELSE FALSE END
    LIMIT 1
  ) matched ON TRUE
  WHERE matched.id IS NOT NULL OR walk.inspected_position = `)
  query.append(cap).append(sql`
  ORDER BY walk.sort_at DESC, walk.result_id DESC
  LIMIT ${safeLimit + 1}`)
  return query
}

function appendDeliveryWalk(
  query: SQLStatement,
  options: FeedPageQueryOptions,
  cap: SQLStatement,
  canUseFollowLinks: boolean,
): void {
  const { cutoffDate, itemCutoffId, cursorSortAt, cursorId } = options
  if (canUseFollowLinks) {
    appendDirectDeliveries(
      query,
      options,
      cap,
      sql` AND NOT (SELECT use_follow_links FROM follow_walk)`,
    )
    query.append(sql` UNION ALL `)
    appendDirectDeliveries(
      query,
      options,
      cap,
      sql` AND (SELECT use_follow_links FROM follow_walk)
        AND feed_item.id IN (`
        .append(buildFollowedItemLinks(options.feedType, itemCutoffId))
        .append(sql`)`),
    )
  } else {
    appendDirectDeliveries(query, options, cap)
  }
  query.append(sql` UNION ALL
    (SELECT share.id AS result_id, share.rss_feed_item_id AS entity_id,
      share.sort_at, 'share'::text AS delivery_type, share.shared_by_id, share.created_at AS shared_at
    FROM rss_feed_item_feed_shares share
    WHERE ${options.includeSharedItems}
      AND share.recipient_user_id = ${options.currentUserId ?? '00000000-0000-0000-0000-000000000000'}
      AND share.sort_at >= ${cutoffDate}`)
  if (cursorSortAt && cursorId)
    query.append(sql` AND (share.sort_at, share.id)
      < (${cursorSortAt}::timestamptz, ${cursorId}::uuid)`)
  query
    .append(sql` ORDER BY share.sort_at DESC, share.id DESC LIMIT `)
    .append(cap)
    .append(sql`)`)
}

function appendRelatedEligibility(
  query: SQLStatement,
  item: SQLStatement,
  options: FeedPageQueryOptions,
): void {
  appendRssFeedItemRelatedFilters(query, {
    currentUserId: options.currentUserId,
    currentUserIsAdministrator: options.currentUserIsAdministrator,
    hasRelatedPosts: options.filters.has_related_posts,
    topicIds: options.filters.topic_ids,
    hashtagTopicIds: options.filters.hashtag_topic_ids,
    hashtagAliasIds: options.filters.hashtag_alias_ids,
    hasUnknownHashtag: options.filters.has_unknown_hashtag,
    rssFeedItemId: sql``.append(item).append(sql`.id`),
    rssFeedItemUrlId: sql``.append(item).append(sql`.url_id`),
  })
}

function appendDirectDeliveries(
  query: SQLStatement,
  options: FeedPageQueryOptions,
  cap: SQLStatement,
  strategy?: SQLStatement,
): void {
  const { cutoffDate, itemCutoffId, cursorSortAt, cursorId } = options
  query.append(sql`
    (SELECT feed_item.id AS result_id, feed_item.id AS entity_id,
      feed_item.published_at AS sort_at, 'direct'::text AS delivery_type,
      NULL::uuid AS shared_by_id, NULL::timestamptz AS shared_at
    FROM rss_feed_items feed_item
    WHERE ${options.includeDirectItems}
      AND feed_item.deleted_at IS NULL
      AND feed_item.published_at >= ${cutoffDate}
      AND feed_item.id >= ${itemCutoffId}::uuid`)
  if (strategy) query.append(strategy)
  if (cursorSortAt && cursorId)
    query.append(sql` AND (feed_item.published_at, feed_item.id)
      < (${cursorSortAt}::timestamptz, ${cursorId}::uuid)`)
  // Keep each input bounded before the ordered merge.
  query
    .append(sql` ORDER BY feed_item.published_at DESC, feed_item.id DESC LIMIT `)
    .append(cap)
    .append(sql`)`)
}

export function appendCandidatePredicate(
  query: SQLStatement,
  item: SQLStatement,
  options: FeedPageQueryOptions,
  requireFollow: boolean,
): void {
  query.append(sql`(`)
  appendRssFeedItemLocalFilters(query, item, options.filters)
  query.append(sql` AND `)
  appendRelatedEligibility(query, item, options)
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
