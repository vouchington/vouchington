import { read, type QueryOptions } from '@data-stores/psql'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import { firstVisibleRssTextField, visibleRssText } from '@modules/utils'
import sql from 'sql-template-strings'
import { truncateText } from './shared.mts'
import type { NotificationRssFeedItem } from './types.mts'

export async function readRssFeedItems(ids: string[], options: QueryOptions) {
  if (ids.length === 0) return []
  const query = sql`/* hydrateNotificationRssFeedItems */
    SELECT DISTINCT ON (item.id) item.id, item.data,
      COALESCE(feed.title, urls.url, 'RSS Feed') AS feed_name
    FROM rss_feed_items item
    JOIN rss_feed_item_sources source ON source.rss_feed_item_id = item.id
    JOIN rss_feeds feed ON feed.id = source.rss_feed_id
    JOIN urls ON urls.id = item.url_id
    WHERE item.id = ANY(${ids}::uuid[]) AND item.deleted_at IS NULL AND `
  query.append(itemHasDiscoverableSourceSql('item.id')).append(sql`
    ORDER BY item.id, source.created_at ASC
    LIMIT ${ids.length}
  `)
  const { rows } = await read<{
    id: string
    data: Record<string, string | undefined> | null
    feed_name: string
  }>(query, undefined, options)
  return rows.map((row): NotificationRssFeedItem => {
    const data = row.data ?? {}
    const text = firstVisibleRssTextField([
      data.title,
      data.contentSnippet,
      data.description,
      data.summary,
      data['media:description'],
    ])
    return {
      id: row.id,
      feed_name: truncateText(row.feed_name, 100),
      snippet: truncateText(visibleRssText(text), 180),
    }
  })
}
