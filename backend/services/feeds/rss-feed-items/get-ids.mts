import type { PrivateUser } from '@services/users/types'
import type { RssFeedItemFeedOptions, RssFeedItemFeedResponse } from '../types.mts'
import { read } from '@data-stores/psql'
import { buildRssFeedItemFeedPageInfo } from './cursor.mts'
import { resolveRssFeedItemFeedPageOptions } from './get-ids/page-options.mts'
import { buildRssFeedItemPageQuery } from './get-ids/build-page-query.mts'

export async function getRssFeedItemFeedIds(
  currentUser: PrivateUser | null,
  options: RssFeedItemFeedOptions = {},
  asOf: Date = new Date(),
): Promise<RssFeedItemFeedResponse> {
  const { pageOptions, cursorScope } = resolveRssFeedItemFeedPageOptions(currentUser, options, asOf)
  const { safeLimit } = pageOptions
  const query = buildRssFeedItemPageQuery(pageOptions)
  const { rows } = await read(`/* getRssFeedItemFeedIds */ WITH ${query.text}`, query.values)
  const hasNextPage = rows.length > safeLimit
  const pageRows = rows.slice(0, safeLimit)
  return {
    results: pageRows.map(row => ({
      __entity_type: 'rss_feed_item' as const,
      id: row.result_id as string,
      entity_id: row.entity_id as string,
      published_at: row.published_at as Date,
      story_id: (row.story_id as string | null) ?? null,
      delivery_type: row.delivery_type as 'direct' | 'share',
      ...(row.shared_by_id ? { shared_by_id: row.shared_by_id as string } : {}),
      ...(row.shared_at ? { shared_at: row.shared_at as Date } : {}),
    })),
    page_info: buildRssFeedItemFeedPageInfo(
      pageRows.map(row => ({
        cursor_sort_at: row.cursor_sort_at as string,
        cursor_id: row.result_id as string,
      })),
      hasNextPage,
      cursorScope,
    ),
  }
}
