import type { PrivateUser } from '@services/users/types'
import type { RssFeedItemFeedOptions, RssFeedItemFeedResponse } from '../types.mts'
import { read, withPrimaryReads, type QueryOptions } from '@data-stores/psql'
import { getRssFeedItemsWorkLimit } from '@services/rss-feed-items/work-limits'
import { getEntityRelationsWorkLimit } from '@services/entity-relations/work-limits'
import { buildRssFeedItemFeedPageInfo } from './cursor.mts'
import { resolveRssFeedItemFeedPageOptions } from './get-ids/page-options.mts'
import { buildRssFeedItemPageQuery, type RssFeedItemPageRow } from './get-ids/build-page-query.mts'

export async function getRssFeedItemFeedIds(
  currentUser: PrivateUser | null,
  options: RssFeedItemFeedOptions = {},
  asOf: Date = new Date(),
  queryOptions: QueryOptions = {},
): Promise<RssFeedItemFeedResponse> {
  const { pageOptions, cursorScope } = resolveRssFeedItemFeedPageOptions(currentUser, options, asOf)
  if (options.has_unknown_hashtag) {
    return {
      results: [],
      page_info: buildRssFeedItemFeedPageInfo([], false, cursorScope),
    }
  }
  const { safeLimit } = pageOptions
  const feedCap = getRssFeedItemsWorkLimit('feed_inspected_row_cap')
  const query = buildRssFeedItemPageQuery({
    ...pageOptions,
    inspectedRowCap:
      options.read === false && currentUser
        ? Math.min(feedCap, getEntityRelationsWorkLimit('unread_candidate_limit'))
        : feedCap,
  })
  const readPage = () =>
    read<RssFeedItemPageRow>(
      `/* getRssFeedItemFeedIds */ WITH ${query.text}`,
      query.values,
      queryOptions,
    )
  const { rows } = await (options.read !== undefined && currentUser
    ? withPrimaryReads(readPage)
    : readPage())
  const matches = rows.filter(row => row.matches_filters)
  const pageRows = matches.slice(0, safeLimit)
  const tail = rows.at(-1)
  // A matching lookahead must stay reachable. Otherwise continue past the last inspected key.
  const continuation =
    matches.length > safeLimit ? pageRows.at(-1) : tail?.reached_scan_cap ? tail : undefined
  const page: RssFeedItemFeedResponse = {
    results: pageRows.map(row => ({
      __entity_type: 'rss_feed_item' as const,
      id: row.result_id,
      entity_id: row.entity_id,
      published_at: row.published_at,
      story_id: row.story_id,
      delivery_type: row.delivery_type,
      ...(row.note ? { note: row.note } : {}),
      ...(row.shared_by_id ? { shared_by_id: row.shared_by_id } : {}),
      ...(row.shared_at ? { shared_at: row.shared_at } : {}),
    })),
    page_info: buildRssFeedItemFeedPageInfo(
      pageRows.map(row => ({
        cursor_sort_at: row.cursor_sort_at,
        cursor_id: row.result_id,
      })),
      continuation !== undefined,
      cursorScope,
      continuation && {
        cursor_sort_at: continuation.cursor_sort_at,
        cursor_id: continuation.result_id,
      },
    ),
  }
  return page
}
