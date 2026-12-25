import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { primarySourceSql } from '@modules/feed-query-builders/primary-source-sql'
import { getFeedTitle } from '@ts-shared/utils/source-topic-name'
import sql from 'sql-template-strings'
import type { ViewRssFeedItem } from './types.mts'

/** The parts of an item that classifier prompts read. A `ViewRssFeedItem` also satisfies it. */
export type RssFeedItemClassifierContent = Pick<ViewRssFeedItem, 'id' | 'published_at' | 'data'> & {
  /** The primary source feed. */
  rss_feed: Pick<ViewRssFeedItem['rss_feed'], 'title'>
}

type ClassifierContentRow = Pick<ViewRssFeedItem, 'id' | 'published_at' | 'data'> & {
  feed_title: string | null
  topic_name: string
}

/**
 * The classifier content of each item that `view_rss_feed_items` would return, by id. Items the
 * view hides are absent from the map.
 *
 * It does not read the view: each new connection spends far more time and memory planning the view
 * than running it, and classifiers use almost none of its columns. The source ranking and the topic
 * condition match the view.
 */
export async function getRssFeedItemClassifierContent(
  ids: readonly string[],
  options: QueryOptions = {},
): Promise<ReadonlyMap<string, RssFeedItemClassifierContent>> {
  if (ids.length === 0) return new Map()
  const { rows } = await read<ClassifierContentRow>(
    sql`/* getRssFeedItemClassifierContent */
    SELECT item.id, item.published_at, item.data, primary_source.feed_title, primary_source.topic_name
    FROM rss_feed_items item
    CROSS JOIN LATERAL (`.append(primarySourceSql('item.id')).append(sql`
    ) primary_source
    WHERE item.id = ANY(${ids}::uuid[])
      AND item.deleted_at IS NULL
      AND primary_source.topic_deleted_at IS NULL
      AND primary_source.merged_into_topic_id IS NULL
  `),
    options,
  )
  return new Map(
    rows.map(({ feed_title, topic_name, ...item }) => [
      item.id,
      { ...item, rss_feed: { title: getFeedTitle(feed_title, topic_name) } },
    ]),
  )
}
