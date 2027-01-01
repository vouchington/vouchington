import { shareNoteColumn } from '@services/notifications/delivery-notes'
import sql, { type SQLStatement } from 'sql-template-strings'
import { appendPersonalizedExclusionCTEs } from './personalized-exclusions.mts'
import {
  appendRssFeedItemRelatedFilters,
  appendRssFeedItemLocalFilters,
} from './eligibility-filters.mts'
import { appendFollowMembershipFilter } from './follow-membership.mts'
import {
  appendDeliveryWalk,
  appendFollowWalkStrategy,
  type FeedPageQueryOptions,
} from './page-deliveries.mts'
import { rssFeedItemsWorkMaxValues } from '@services/rss-feed-items/work-limits'

export type RssFeedItemPageRow = {
  result_id: string
  entity_id: string
  story_id: string | null
  delivery_type: 'direct' | 'share'
  note?: string | null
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
  const canUseFollowLinks = appendFollowWalkStrategy(query, options)
  const unreadViewer = options.filters.read === false ? options.currentUserId : undefined
  query
    .append(sql`
  SELECT walk.result_id, walk.entity_id, matched.published_at, matched.story_id, walk.delivery_type,
    walk.shared_by_id, walk.shared_at, `)
    .append(shareNoteColumn(options.currentUserId, 'walk')).append(sql`,
    to_char(walk.sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_sort_at,
    matched.id IS NOT NULL AS matches_filters,
    walk.inspected_position = `)
  query.append(cap).append(sql` AS reached_scan_cap
  FROM (`)
  if (unreadViewer) query.append(sql`WITH inspected AS MATERIALIZED (`)
  query.append(sql`
    SELECT delivery.result_id, delivery.entity_id, delivery.delivery_type, delivery.shared_by_id,
      delivery.shared_at, delivery.sort_at,
      row_number() OVER (ORDER BY delivery.sort_at DESC, delivery.result_id DESC) AS inspected_position
    FROM (`)
  appendDeliveryWalk(query, options, cap, canUseFollowLinks)
  query
    .append(sql`
    ) delivery
    ORDER BY delivery.sort_at DESC, delivery.result_id DESC
    LIMIT `)
    .append(cap)
  if (unreadViewer) appendUnreadDeliveries(query, unreadViewer, cap)
  query.append(sql`
  ) walk
  LEFT JOIN LATERAL (
    SELECT rss_feed_items.id, rss_feed_items.published_at, rss_feed_items.story_id
    FROM rss_feed_items
    WHERE `)
  if (unreadViewer) query.append(sql`walk.unread AND `)
  query.append(sql`rss_feed_items.id = walk.entity_id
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
  appendRelatedEligibility(query, sql`rss_feed_items`, options, !!unreadViewer)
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

// A read delivery at the cap carries the raw cursor but must never yield a match.
function appendUnreadDeliveries(query: SQLStatement, viewer: string, cap: SQLStatement) {
  query
    .append(sql`
    ), read_ids AS MATERIALIZED (
      SELECT object_id FROM relation__user__read__rss_feed_item
      WHERE subject_id = ${viewer}::uuid AND deleted_at IS NULL
        AND object_id = ANY(ARRAY(SELECT entity_id FROM inspected))
    )
    SELECT inspected.*, read_ids.object_id IS NULL AS unread
    FROM inspected LEFT JOIN read_ids ON read_ids.object_id = inspected.entity_id
    WHERE read_ids.object_id IS NULL OR inspected.inspected_position = `)
    .append(cap)
    .append(sql` ORDER BY inspected.sort_at DESC, inspected.result_id DESC`)
}

function appendRelatedEligibility(
  query: SQLStatement,
  item: SQLStatement,
  options: FeedPageQueryOptions,
  readAlreadyChecked = false,
): void {
  if (!readAlreadyChecked && options.currentUserId && options.filters.read !== undefined) {
    query.append(sql`(SELECT EXISTS (
      SELECT 1 FROM relation__user__read__rss_feed_item
      WHERE subject_id = ${options.currentUserId}::uuid AND object_id = `)
    query.append(item).append(sql`.id AND deleted_at IS NULL
    )) = ${options.filters.read} AND `)
  }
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
