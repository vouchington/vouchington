import { viewedScope } from './viewed-scope.mts'
import type { QueryOptions } from '@data-stores/psql/types'
import {
  buildPageInfo,
  decodeScopedScoreCursor,
  decodeUuidCursor,
  isTimestampCursor,
} from '@modules/pagination'
import {
  RECENTLY_VIEWED_ZSET_LIMIT,
  searchRecentlyViewedPage,
  type RecentlyViewedOwner,
} from '@services/recently-viewed'
import { filterRssFeedIdsByFeedType, getRssFeedsByIdBatch } from '@services/rss-feeds/get-batch'
import type { ViewRssFeed } from '@services/rss-feeds/types'
import { compactResults, getRssFeedRelationRows } from '@services/users/profile-collection-ids'
import {
  RSS_FEED_LIST_TABLES,
  type RssFeedListType,
} from '@services/users/profile-collection-tables'
import { getRssFeedByIdCachedBatch } from './rss-feeds.mts'
import type { PageInfo } from '@voucha/types/pagination'

type RssFeedType = 'article' | 'podcast' | 'video' | 'mixed'

async function getUserViewedRssFeedsCollection(
  owner: RecentlyViewedOwner,
  pagination: { limit: number; after?: string; feedType?: RssFeedType },
  options: QueryOptions = {},
): Promise<{ results: ViewRssFeed[]; page_info: PageInfo }> {
  const { limit, after, feedType } = pagination

  const baseScope = `${viewedScope(owner)}:rss-feeds:viewed`
  const scope = feedType ? `${baseScope}:${feedType}` : baseScope
  const afterCursor = after
    ? decodeScopedScoreCursor(after, scope, 'Invalid viewed-rss-feed cursor')
    : undefined
  // Only filtering by type needs the remaining window because Valkey stores no feed type.
  let rows = await searchRecentlyViewedPage(
    'rss_feed',
    owner,
    feedType ? RECENTLY_VIEWED_ZSET_LIMIT : limit + 1,
    afterCursor,
  )
  if (feedType) {
    const matchingIds = await filterRssFeedIdsByFeedType(
      rows.map(row => row.id),
      feedType,
      options,
    )
    rows = rows.filter(row => matchingIds.has(row.id))
  }
  const hasNextPage = rows.length > limit
  const pageRows = rows.slice(0, limit)
  const page_info = buildPageInfo(pageRows, {
    hasNextPage,
    getCursor: row => ({ score: row.score, id: row.id, scope }),
  })
  if (pageRows.length === 0) return { results: [], page_info }
  const ids = pageRows.map(row => row.id)
  // A type filter has already dropped deleted feeds. Without one, only this live read can:
  // view_rss_feeds keeps soft-deleted feeds, so a cached entry cannot say whether to hide one.
  // A caller's transaction can hold rows the shared cache cannot see.
  const rssFeeds =
    feedType && !(options.query || options.client)
      ? await getRssFeedByIdCachedBatch(ids)
      : await getRssFeedsByIdBatch(ids, options, { excludeDeleted: true })
  return { results: compactResults(rssFeeds), page_info }
}

export async function getUserRssFeedsCollection(
  owner: RecentlyViewedOwner,
  listType: RssFeedListType = 'following',
  paginationOptions: {
    limit?: number
    after?: string
    feedType?: RssFeedType
  } = {},
  options: QueryOptions = {},
): Promise<{ results: ViewRssFeed[]; page_info: PageInfo }> {
  const { limit = 25, after, feedType } = paginationOptions

  if (listType === 'viewed') {
    return getUserViewedRssFeedsCollection(owner, { limit, after, feedType }, options)
  }
  if (typeof owner !== 'string') throw new Error('Relation collections require a user')

  let afterCursor: { timestamp: number; id: string } | undefined
  if (after) {
    const decoded = decodeUuidCursor(
      after,
      isTimestampCursor,
      'Invalid cursor format: expected timestamp cursor',
    )
    afterCursor = decoded
  }

  const relRows = await getRssFeedRelationRows(
    RSS_FEED_LIST_TABLES[listType],
    owner,
    limit + 1,
    options,
    { feedType, after: afterCursor },
  )

  const hasNextPage = relRows.length > limit
  const pageRows = relRows.slice(0, limit)
  const page_info = buildPageInfo(pageRows, {
    hasNextPage,
    getCursor: row => ({ timestamp: row.created_us, id: row.object_id }),
  })

  if (pageRows.length === 0) {
    return { results: [], page_info }
  }

  const feedIds = pageRows.map(r => r.object_id)
  // A caller's transaction can hold rows the shared cache cannot see.
  const rssFeeds =
    options.query || options.client
      ? await getRssFeedsByIdBatch(feedIds, options)
      : await getRssFeedByIdCachedBatch(feedIds)
  return { results: compactResults(rssFeeds), page_info }
}
