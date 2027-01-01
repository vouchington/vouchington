import { getRssFeedItemsWorkLimit } from '@services/rss-feed-items/work-limits'
import { activeShare } from '../../active-share.mts'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedOptions, RssFeedItemFeedType } from '../../types.mts'
import { buildRelevantProxyFollow } from './viewer-membership.mts'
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

export function appendFollowWalkStrategy(
  query: SQLStatement,
  options: FeedPageQueryOptions,
): boolean {
  const { itemCutoffId } = options
  // Direct follow indexes cannot enumerate a community's source and topic lists.
  if (options.feedType === 'follow_communities') return false
  const canUseFollowLinks =
    options.includeDirectItems && Boolean(options.currentUserId) && !options.communityId
  if (canUseFollowLinks) {
    const probeLimit = FOLLOW_WALK_LINK_THRESHOLD + 1
    const includesTopics = options.feedType !== 'follow_rss_feeds'
    if (includesTopics) {
      const aliasCap = getRssFeedItemsWorkLimit('feed_alias_key_cap')
      const aliasProbeLimit = aliasCap + 1
      // A topic normally contributes at least its slug alias. Bound the input array
      // independently too, so topics without aliases cannot make it unbounded.
      query.append(sql`, followed_topics AS (
        SELECT follow.object_id
        FROM relation__user__follow__topic follow
        WHERE follow.subject_id = (SELECT user_id FROM viewer_scope) AND follow.deleted_at IS NULL
        LIMIT ${aliasProbeLimit}
      ), followed_aliases AS (
        SELECT alias.id FROM followed_topics follow
        CROSS JOIN LATERAL (
          SELECT id FROM topic_aliases WHERE topic_id = follow.object_id LIMIT ${aliasProbeLimit}
        ) alias
        LIMIT ${aliasProbeLimit}
      ), alias_budget AS (
        SELECT (SELECT count(*) FROM followed_topics) <= ${aliasCap}
          AND (SELECT count(*) FROM followed_aliases) <= ${aliasCap} AS within_cap
      )`)
    }
    // Below the overflow row the probe contains every link, so reuse it for keyed delivery.
    query
      .append(sql`, recent_links AS (`)
      .append(buildFollowedItemLinks(options.feedType, itemCutoffId, probeLimit))
      .append(sql`
        LIMIT ${probeLimit}
      ), follow_walk AS (
      SELECT CASE WHEN viewer.has_proxy_follow AND `)
      .append(buildRelevantProxyFollow(options.feedType))
      .append(sql` THEN FALSE
        WHEN (SELECT count(*) FROM recent_links) > ${FOLLOW_WALK_LINK_THRESHOLD} THEN FALSE
        ELSE `)
      .append(includesTopics ? sql`(SELECT within_cap FROM alias_budget)` : sql`TRUE`).append(sql`
      END AS use_follow_links
      FROM viewer_scope viewer
    )`)
  }
  return canUseFollowLinks
}

export function appendDeliveryWalk(
  query: SQLStatement,
  options: FeedPageQueryOptions,
  cap: SQLStatement,
  canUseFollowLinks: boolean,
): void {
  const { cutoffDate, cursorSortAt, cursorId } = options
  appendDirectDeliveries(query, options, cap, canUseFollowLinks)
  if (canUseFollowLinks) {
    query.append(sql` UNION ALL `)
    appendFollowedDirectDeliveries(query, options, cap)
  }
  query
    .append(sql` UNION ALL
    (SELECT share.id AS result_id, share.rss_feed_item_id AS entity_id,
      share.sort_at, 'share'::text AS delivery_type, share.shared_by_id, share.created_at AS shared_at
    FROM rss_feed_item_feed_shares share
    WHERE ${options.includeSharedItems}`)
    .append(activeShare('share')).append(sql`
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

function appendDirectDeliveries(
  query: SQLStatement,
  options: FeedPageQueryOptions,
  cap: SQLStatement,
  canUseFollowLinks: boolean,
): void {
  query.append(sql`
    (SELECT feed_item.id AS result_id, feed_item.id AS entity_id,
      feed_item.published_at AS sort_at, 'direct'::text AS delivery_type,
      NULL::uuid AS shared_by_id, NULL::timestamptz AS shared_at
    FROM rss_feed_items feed_item
    WHERE ${options.includeDirectItems}`)
  if (canUseFollowLinks) query.append(sql` AND NOT (SELECT use_follow_links FROM follow_walk)`)
  if (options.feedType === 'follow_communities') {
    // With no visible list, avoid paging through a week of unrelated publications.
    query
      .append(sql` AND (SELECT `)
      .append(buildRelevantProxyFollow(options.feedType))
      .append(sql` FROM viewer_scope viewer)`)
  }
  appendDirectItemBounds(query, options)
  // Keep each input bounded before the ordered merge.
  query
    .append(sql` ORDER BY feed_item.published_at DESC, feed_item.id DESC LIMIT `)
    .append(cap)
    .append(sql`)`)
}

function appendFollowedDirectDeliveries(
  query: SQLStatement,
  options: FeedPageQueryOptions,
  cap: SQLStatement,
): void {
  query.append(sql`
    (SELECT linked_item.id AS result_id, linked_item.id AS entity_id,
      linked_item.published_at AS sort_at, 'direct'::text AS delivery_type,
      NULL::uuid AS shared_by_id, NULL::timestamptz AS shared_at
    FROM (
      SELECT DISTINCT item_id FROM recent_links
      WHERE (SELECT use_follow_links FROM follow_walk)
    ) followed
    CROSS JOIN LATERAL (
      SELECT feed_item.id, feed_item.published_at
      FROM rss_feed_items feed_item
      WHERE feed_item.id = followed.item_id`)
  appendDirectItemBounds(query, options)
  // Keep this a keyed lookup. A semijoin can instead scan the publication index.
  query
    .append(sql`
      LIMIT 1
    ) linked_item
    ORDER BY linked_item.published_at DESC, linked_item.id DESC
    LIMIT `)
    .append(cap)
    .append(sql`)`)
}

function appendDirectItemBounds(query: SQLStatement, options: FeedPageQueryOptions): void {
  const { cutoffDate, itemCutoffId, cursorSortAt, cursorId } = options
  query.append(sql` AND feed_item.deleted_at IS NULL
    AND feed_item.published_at >= ${cutoffDate}
    AND feed_item.id >= ${itemCutoffId}::uuid`)
  if (cursorSortAt && cursorId)
    query.append(sql` AND (feed_item.published_at, feed_item.id)
      < (${cursorSortAt}::timestamptz, ${cursorId}::uuid)`)
}
