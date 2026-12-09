import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import { storyMemberWalkSql } from '@modules/feed-query-builders/story-member-walk-sql'
import { storyOfficialItemIdSql } from '@modules/feed-query-builders/story-official-item-sql'
import { getStoryRelatedItemsConfig } from './story-related-items-config.mts'
import type { BasicUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { RssFeedItemFeedType } from '@services/feeds/types'
import { appendRssFeedItemEligibilityFilters } from '@services/feeds/rss-feed-items/get-ids/eligibility-filters'
import {
  appendFollowMembershipFilter,
  buildFollowedSourceMatch,
} from '@services/feeds/rss-feed-items/get-ids/follow-membership'
import { appendPersonalizedExclusionCTEs } from '@services/feeds/rss-feed-items/get-ids/personalized-exclusions'

export type FeedStoryExpansionRow = {
  story_id: string | null
  entity_id: string
  delivery_type: 'direct' | 'share'
}
export type FeedStoryExpansions = Record<string, { item_ids: string[] }>
export type FeedStoryExpansionOptions = {
  feed_type?: RssFeedItemFeedType
  community_id?: string
  min_score_follow_rss_feeds?: number
  min_score_follow_topics?: number
}

/**
 * For each story on a personalized feed page, the items to show under its matched item `X`:
 * `[official, X, ...up to K other followed members]`.
 *
 * - `X` is the feed's matched item, always present.
 * - `official` is `stories.official_rss_feed_item_id`, read by key. It is shown even when the
 *   viewer does not follow its source, but it must pass the viewer's mutes, hidden items and
 *   blocked or excluded hostnames. It is omitted when it equals `X`.
 * - The others are members from sources or topics the viewer follows, excluding `X` and the
 *   official item, with the same viewer eligibility, ordered `COALESCE(votes_score_sort, 0) DESC,
 *   id DESC`. Only the first `feed_expansion_scan_limit` members of that order are examined per
 *   story, so a story whose top-ranked members are mostly unfollowed cannot make the walk
 *   unbounded; `feed_expansion_limit` (K, may be 0) caps how many are kept.
 */
export async function getFeedStoryExpansions(
  currentUser: BasicUser | null,
  results: readonly FeedStoryExpansionRow[],
  options: FeedStoryExpansionOptions,
  queryOptions: QueryOptions = {},
): Promise<FeedStoryExpansions> {
  const matchedByStory = new Map<string, string>()
  for (const result of results) {
    if (result.delivery_type === 'share' || !result.story_id || matchedByStory.has(result.story_id))
      continue
    matchedByStory.set(result.story_id, result.entity_id)
  }
  if (matchedByStory.size === 0) return {}

  const { feed_expansion_limit, feed_expansion_scan_limit } = getStoryRelatedItemsConfig()
  const query = buildFeedStoryExpansionQuery({
    currentUser,
    options,
    storyIds: [...matchedByStory.keys()],
    matchedItemIds: [...matchedByStory.values()],
    limit: feed_expansion_limit,
    scanLimit: feed_expansion_scan_limit,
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

function buildFeedStoryExpansionQuery({
  currentUser,
  options,
  storyIds,
  matchedItemIds,
  limit,
  scanLimit,
}: {
  currentUser: BasicUser | null
  options: FeedStoryExpansionOptions
  storyIds: string[]
  matchedItemIds: string[]
  limit: number
  scanLimit: number
}): SQLStatement {
  const viewer = {
    currentUserId: currentUser?.id,
    currentUserIsAdministrator: currentUser?.roles.includes('administrator') ?? false,
  }
  const eligibility = (alias: string, requireFollow: boolean): SQLStatement => {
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
    if (requireFollow)
      appendFollowMembershipFilter(
        predicate,
        sql``.append(item).append(sql`.id`),
        sql``.append(item).append(sql`.votes_score_net`),
        options.feed_type ?? 'any',
        options.min_score_follow_rss_feeds ?? -5,
        options.min_score_follow_topics ?? 0,
      )
    return predicate.append(sql`)`)
  }

  const query = appendPersonalizedExclusionCTEs(sql``, currentUser?.id, options.community_id)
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
      // viewer's mutes, hides and blocks its source must be discoverable, as in search, unless the
      // viewer follows that source.
      memberEligibility: sql`(`
        .append(eligibility('official_member', false))
        .append(sql` AND (`)
        .append(itemHasDiscoverableSourceSql('official_member.id'))
        .append(sql` OR `)
        .append(buildFollowedSourceMatch(sql`official_member.id`))
        .append(sql`))`),
    }),
  )
  query.append(sql` AS official_item_id
    FROM requested
  )
  SELECT official.story_id, 0 AS kind_rank, 0::float8 AS rank_score, official.official_item_id AS id
  FROM official
  WHERE official.official_item_id IS NOT NULL
    AND official.official_item_id <> official.matched_item_id
  UNION ALL
  SELECT official.story_id, 1, 0::float8, official.matched_item_id FROM official`)
  if (limit > 0) {
    query.append(sql`
  UNION ALL
  SELECT official.story_id, 2, other.rank_score, other.id
  FROM official
  CROSS JOIN LATERAL (
    SELECT member.id, member.rank_score
    FROM `)
    query.append(
      storyMemberWalkSql({
        selectSql: `member_scan.id, member_scan.url_id, member_scan.votes_score_net,
      member_scan.deleted_at, COALESCE(member_scan.votes_score_sort, 0) AS rank_score`,
        storyIdSql: sql`official.story_id`,
        memberAlias: 'member_scan',
        memberEligibility: sql`member_scan.id <> official.matched_item_id
      AND member_scan.id IS DISTINCT FROM official.official_item_id`,
        limit: scanLimit,
      }),
    )
    query.append(sql` member
    WHERE `)
    query.append(eligibility('member', true))
    query.append(sql`
    ORDER BY member.rank_score DESC, member.id DESC
    LIMIT `)
    query.append(String(limit))
    query.append(sql`
  ) other`)
  }
  return query.append(sql`
  ORDER BY story_id, kind_rank, rank_score DESC, id DESC`)
}
