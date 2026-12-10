import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { storyOfficialItemIdSql } from '@modules/feed-query-builders/story-official-item-sql'
import { getStoryRelatedItemsConfig } from './story-related-items-config.mts'
import type { PrivateUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedOptions } from '@services/feeds/types'
import { resolveRssFeedItemFeedPageOptions } from '@services/feeds/rss-feed-items/get-ids/page-options'
import type { FeedPageQueryOptions } from '@services/feeds/rss-feed-items/get-ids/build-page-query'
import { buildFeedStoryWindowCte } from '@services/feeds/rss-feed-items/get-ids/story-window'
import { appendRssFeedItemEligibilityFilters } from '@services/feeds/rss-feed-items/get-ids/eligibility-filters'
import { buildRssFeedItemSourceMuteFilter } from '@services/feeds/rss-feed-items/get-ids/viewer-eligibility'
import { buildViewerMembership } from '@services/feeds/rss-feed-items/get-ids/viewer-membership'
import { appendPersonalizedExclusionCTEs } from '@services/feeds/rss-feed-items/get-ids/personalized-exclusions'

export type FeedStoryExpansionRow = {
  story_id: string | null
  entity_id: string
  delivery_type: 'direct' | 'share'
}
export type FeedStoryExpansions = Record<string, { item_ids: string[] }>

/**
 * For each story on a personalized feed page, the items to show under its matched item `X`:
 * `[official, X, ...up to K other followed members]`.
 *
 * - `X` is the feed's matched item, always present.
 * - `official` is `stories.official_rss_feed_item_id`, read by key. It is shown even when the
 *   viewer does not follow its source, but it must pass the viewer's mutes, hidden items and
 *   blocked or excluded hostnames, and one of its sources must be both unmuted and discoverable or
 *   followed by the viewer. It is omitted when it equals `X`.
 * - The others come from the feed's own walk window: the next `feed_expansion_window_pages` pages
 *   of the viewer's eligible items from the page cursor, read with the page's own predicate. Each
 *   placed story's members in that window, excluding `X` and the official item, are ranked
 *   `COALESCE(votes_score_sort, 0) DESC, id DESC` and the first K (`feed_expansion_limit`, may be
 *   0) are kept. The window is a fixed multiple of the page, never the whole story, and fetches
 *   at most `feed_expansion_window_scan_limit` candidate feed rows, so a followed member outside it
 *   does not appear.
 * - Only direct deliveries are expanded: a story that reaches the page only through a share has no
 *   entry.
 */
export async function getFeedStoryExpansions(
  currentUser: PrivateUser | null,
  results: readonly FeedStoryExpansionRow[],
  options: RssFeedItemFeedOptions,
  queryOptions: QueryOptions = {},
): Promise<FeedStoryExpansions> {
  const matchedByStory = new Map<string, string>()
  for (const result of results) {
    if (result.delivery_type === 'share' || !result.story_id || matchedByStory.has(result.story_id))
      continue
    matchedByStory.set(result.story_id, result.entity_id)
  }
  if (matchedByStory.size === 0) return {}

  const { feed_expansion_limit, feed_expansion_window_pages, feed_expansion_window_scan_limit } =
    getStoryRelatedItemsConfig()
  const { pageOptions } = resolveRssFeedItemFeedPageOptions(currentUser, options)
  const query = buildFeedStoryExpansionQuery({
    currentUser,
    pageOptions,
    storyIds: [...matchedByStory.keys()],
    matchedItemIds: [...matchedByStory.values()],
    limit: feed_expansion_limit,
    windowLimit: pageOptions.safeLimit * feed_expansion_window_pages,
    scanLimit: feed_expansion_window_scan_limit,
  })
  const { rows } = await read<{ story_id: string; id: string }>(
    `/* getFeedStoryExpansions */ WITH ${query.text}`,
    query.values,
    queryOptions,
  )
  const expansions: FeedStoryExpansions = {}
  for (const row of rows) (expansions[row.story_id] ??= { item_ids: [] }).item_ids.push(row.id)
  return expansions
}

/** One enabled, unmuted source of the item that is discoverable or that the viewer follows. */
function officialSourceEligibility(itemId: SQLStatement): SQLStatement {
  return sql`EXISTS (
    SELECT 1
    FROM rss_feed_item_sources rfis
    JOIN rss_feeds rf ON rf.id = rfis.rss_feed_id
      AND rf.is_enabled = TRUE AND rf.deleted_at IS NULL
    WHERE rfis.rss_feed_item_id = `
    .append(itemId)
    .append(buildRssFeedItemSourceMuteFilter())
    .append(
      sql`
      AND (COALESCE((SELECT current_state.is_enabled AND current_state.is_discoverable
        FROM view_rss_feed_current_states current_state
        WHERE current_state.rss_feed_id = rf.id), FALSE)
        OR `,
    )
    .append(buildViewerMembership(sql`rfis.rss_feed_id`, 'follow', 'rss_feed'))
    .append(sql`))`)
}

function buildFeedStoryExpansionQuery({
  currentUser,
  pageOptions,
  storyIds,
  matchedItemIds,
  limit,
  windowLimit,
  scanLimit,
}: {
  currentUser: PrivateUser | null
  pageOptions: FeedPageQueryOptions
  storyIds: string[]
  matchedItemIds: string[]
  limit: number
  windowLimit: number
  scanLimit: number
}): SQLStatement {
  const viewer = {
    currentUserId: currentUser?.id,
    currentUserIsAdministrator: currentUser?.roles.includes('administrator') ?? false,
  }
  const officialEligibility = (alias: string): SQLStatement => {
    const item = sql``.append(alias)
    const predicate = sql`(`
    appendRssFeedItemEligibilityFilters(predicate, {
      ...viewer,
      hasRelatedPosts: undefined,
      mediaTypes: [],
      textSearchQuery: undefined,
      topicIds: undefined,
      hashtagTopicIds: undefined,
      hashtagAliasIds: undefined,
      hasUnknownHashtag: undefined,
      rssFeedItemId: sql``.append(item).append(sql`.id`),
      rssFeedItemUrlId: sql``.append(item).append(sql`.url_id`),
      rssFeedItemTable: item,
    })
    return predicate.append(sql`)`)
  }

  const query = appendPersonalizedExclusionCTEs(sql``, currentUser?.id, pageOptions.communityId)
  query.append(sql`, requested AS (
    SELECT story_id, matched_item_id
    FROM UNNEST(${storyIds}::uuid[], ${matchedItemIds}::uuid[]) AS input(story_id, matched_item_id)
  ), official AS (
    SELECT requested.story_id, requested.matched_item_id,
      `)
  query.append(
    storyOfficialItemIdSql({
      storyIdSql: sql`requested.story_id`,
      memberAlias: 'official_member',
      // The official item may come from a source the viewer does not follow, so besides the
      // viewer's mutes, hides and blocks, one and the same source must be unmuted and either
      // discoverable, as in search, or followed by the viewer.
      memberEligibility: sql`(`
        .append(officialEligibility('official_member'))
        .append(sql` AND `)
        .append(officialSourceEligibility(sql`official_member.id`))
        .append(sql`)`),
    }),
  )
  query.append(sql` AS official_item_id
    FROM requested
  )`)
  if (limit > 0)
    query.append(sql`, `).append(buildFeedStoryWindowCte(pageOptions, windowLimit, scanLimit))
  query.append(sql`
  SELECT official.story_id, 0 AS kind_rank, 0::float8 AS rank_score, official.official_item_id AS id
  FROM official
  WHERE official.official_item_id IS NOT NULL
    AND official.official_item_id <> official.matched_item_id
  UNION ALL
  SELECT official.story_id, 1, 0::float8, official.matched_item_id FROM official`)
  if (limit > 0) {
    query.append(sql`
  UNION ALL
  SELECT ranked.story_id, 2, ranked.rank_score, ranked.id
  FROM (
    SELECT official.story_id, member.id, member.rank_score,
      row_number() OVER (
        PARTITION BY official.story_id ORDER BY member.rank_score DESC, member.id DESC
      ) AS member_rank
    FROM official
    JOIN window_items member ON member.story_id = official.story_id
    WHERE member.id <> official.matched_item_id
      AND member.id IS DISTINCT FROM official.official_item_id
  ) ranked
  WHERE ranked.member_rank <= `)
    query.append(String(limit))
  }
  return query.append(sql`
  ORDER BY story_id, kind_rank, rank_score DESC, id DESC`)
}
