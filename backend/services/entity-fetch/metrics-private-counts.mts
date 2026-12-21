import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { countRecentlyViewed, type RecentlyViewedOwner } from '@services/recently-viewed'
import {
  USER_PROFILE_COLLECTIONS,
  type UserProfileCollection,
} from '@ts-shared/user-profile-collections'
import type { UserMetrics } from '@services/users/types'
import {
  getProfileCountCap,
  profileCountProbeLimit,
  toCappedCount,
  type CappedCount,
} from '@services/users/profile-count-cap'

const RELATION_PRIVATE_COUNT_COLLECTIONS = USER_PROFILE_COLLECTIONS.filter(
  collection =>
    collection.metricGroup === 'private_count' && collection.relation && !collection.recentView,
)

const PRIVATE_COUNT_SELECT_SQL =
  RELATION_PRIVATE_COUNT_COLLECTIONS.map(buildCountSelect).join(',\n      ')

export type PrivateCounts = {
  private_count: NonNullable<UserMetrics['private_count']>
  private_count_capped: NonNullable<UserMetrics['private_count_capped']>
}

/** Each count reads at most the cap plus one row, so a user's saved or hidden total never sets the cost. */
export async function getPrivateCounts(
  userId: string,
  options: QueryOptions,
): Promise<PrivateCounts> {
  const cap = getProfileCountCap()
  const [{ rows }, viewed] = await Promise.all([
    read(
      `/* getPrivateCounts */
    SELECT
      ${PRIVATE_COUNT_SELECT_SQL}
    `,
      [userId, profileCountProbeLimit(cap)],
      options,
    ),
    getRecentlyViewedPrivateCounts(userId),
  ])

  const row = rows[0] as Record<string, number | string | null> | undefined
  const relationCounts = Object.fromEntries(
    RELATION_PRIVATE_COUNT_COLLECTIONS.map(collection => [
      collection.metricKey,
      toCappedCount(row?.[collection.metricKey], cap),
    ]),
  )
  return toPrivateCounts({ ...relationCounts, ...viewed })
}

/**
 * The recently-viewed counts, read from Valkey on every request. They change on every page view,
 * so the owner's cached metrics never hold them; callers merge them in with `withRecentlyViewedCounts`.
 */
export async function getRecentlyViewedPrivateCounts(
  owner: RecentlyViewedOwner,
): Promise<Record<'topics_viewed' | 'rss_feed_items_viewed' | 'rss_feeds_viewed', CappedCount>> {
  const [topicsViewed, rssFeedItemsViewed, rssFeedsViewed] = await Promise.all([
    countRecentlyViewed('topic', owner),
    countRecentlyViewed('rss_feed_item', owner),
    countRecentlyViewed('rss_feed', owner),
  ])
  return {
    topics_viewed: { count: topicsViewed, capped: false },
    rss_feed_items_viewed: { count: rssFeedItemsViewed, capped: false },
    rss_feeds_viewed: { count: rssFeedsViewed, capped: false },
  }
}

/** Replaces the recently-viewed entries of cached private counts with current values. */
export function withRecentlyViewedCounts(
  privateCounts: PrivateCounts,
  viewed: Awaited<ReturnType<typeof getRecentlyViewedPrivateCounts>>,
): PrivateCounts {
  const merged = { ...privateCounts }
  merged.private_count = { ...privateCounts.private_count }
  merged.private_count_capped = { ...privateCounts.private_count_capped }
  for (const [key, value] of Object.entries(viewed) as [keyof typeof viewed, CappedCount][]) {
    merged.private_count[key] = value.count
    merged.private_count_capped[key] = value.capped
  }
  return merged
}

function toPrivateCounts(counts: Record<string, CappedCount>): PrivateCounts {
  const entries = Object.entries(counts)
  return {
    private_count: Object.fromEntries(
      entries.map(([key, value]) => [key, value.count]),
    ) as PrivateCounts['private_count'],
    private_count_capped: Object.fromEntries(
      entries.map(([key, value]) => [key, value.capped]),
    ) as PrivateCounts['private_count_capped'],
  }
}

function buildCountSelect(collection: UserProfileCollection): string {
  const relation = collection.relation
  /* c8 ignore next 3 -- RELATION_PRIVATE_COUNT_COLLECTIONS is prefiltered to relation-backed entries. */
  if (!relation) {
    throw new Error(`Collection ${collection.id} does not have relation metadata`)
  }
  const targetDeletedFilter = relation.targetDeletedAtFilter ? ' AND target.deleted_at IS NULL' : ''
  const userColumn = relation.direction === 'subject' ? 'object_id' : 'subject_id'
  /* c8 ignore next -- no current owner-only private counts use subject-directed relations. */
  const targetColumn = relation.direction === 'subject' ? 'subject_id' : 'object_id'
  const targetJoin =
    relation.targetTable === 'posts'
      ? `JOIN LATERAL (SELECT 1 FROM posts target WHERE target.id = rel.${targetColumn}${targetDeletedFilter} LIMIT 1) matched_post ON TRUE`
      : `JOIN ${relation.targetTable} target ON target.id = rel.${targetColumn}${targetDeletedFilter}`

  return `(SELECT COUNT(*)::INT FROM (SELECT 1 FROM ${relation.tableName} rel ${targetJoin} WHERE rel.${userColumn} = $1 AND rel.deleted_at IS NULL LIMIT $2) probe) AS ${collection.metricKey}`
}
