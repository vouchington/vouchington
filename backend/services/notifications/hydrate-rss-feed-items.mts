import { read, type QueryOptions } from '@data-stores/psql'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import { visibleRssText } from '@modules/utils'
import { getFeedTitle } from '@ts-shared/utils/source-topic-name'
import sql from 'sql-template-strings'
import { truncateText } from './shared.mts'
import type { NotificationRssFeedItem } from './types.mts'

export async function readRssFeedItems(ids: string[], options: QueryOptions) {
  if (ids.length === 0) return []
  const query = sql`/* hydrateNotificationRssFeedItems */
    SELECT DISTINCT ON (item.id) item.id, item.data,
      feed.title AS feed_title, topic.name AS topic_name
    FROM rss_feed_items item
    JOIN rss_feed_item_sources source ON source.rss_feed_item_id = item.id
    JOIN rss_feeds feed ON feed.id = source.rss_feed_id
    LEFT JOIN topics topic ON topic.id = feed.topic_id
      AND topic.deleted_at IS NULL AND topic.merged_into_topic_id IS NULL
    WHERE item.id = ANY(${ids}::uuid[]) AND item.deleted_at IS NULL AND `
  query.append(itemHasDiscoverableSourceSql('item.id')).append(sql`
    ORDER BY item.id, source.created_at ASC
    LIMIT ${ids.length}
  `)
  const { rows } = await read<{
    id: string
    data: Record<string, string | undefined> | null
    feed_title: string | null
    topic_name: string | null
  }>(query, undefined, options)
  return rows.map((row): NotificationRssFeedItem => {
    const data = row.data ?? {}
    const text = visibleRssText(data.title ?? '') || (data.description ?? '')
    return {
      id: row.id,
      feed_name: truncateText(getFeedTitle(row.feed_title, row.topic_name ?? ''), 100),
      snippet: truncateText(text, 180),
    }
  })
}
