import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { getFeedTitle } from '@ts-shared/utils/source-topic-name'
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
 * condition match the view: it ranks the live source feeds first, then drops the item when the
 * winning feed's topic is deleted or merged.
 */
export async function getRssFeedItemClassifierContent(
  ids: readonly string[],
  options: QueryOptions = {},
): Promise<ReadonlyMap<string, RssFeedItemClassifierContent>> {
  if (ids.length === 0) return new Map()
  const { rows } = await read<ClassifierContentRow>(
    `/* getRssFeedItemClassifierContent */
    SELECT item.id, item.published_at, item.data,
      primary_feed.title AS feed_title, primary_topic.name AS topic_name
    FROM rss_feed_items item
    -- no-mistakes-disable-next-line postgres-bounded-statements -- Each requested item joins at most one feed and one topic, both by primary key. The rule does not read the feed's id = (SELECT ... LIMIT 1) as a key lookup (jongleberry/no-mistakes#9282).
    JOIN rss_feeds primary_feed ON primary_feed.id = (
      SELECT rss_feeds.id
      -- no-mistakes-disable-next-line postgres-required-predicates: the view ranks feeds of deleted and merged topics too, then drops the item when one wins; the outer WHERE applies both predicates to the winner
      FROM rss_feed_item_sources
      JOIN rss_feeds ON rss_feeds.id = rss_feed_item_sources.rss_feed_id
      JOIN topics ON topics.id = rss_feeds.topic_id
      WHERE rss_feed_item_sources.rss_feed_item_id = item.id
        AND rss_feeds.deleted_at IS NULL
      ORDER BY
        rss_feeds.is_enabled DESC,
        rss_feeds.is_discoverable DESC,
        topics.votes_score_sort DESC,
        rss_feed_item_sources.created_at ASC
      LIMIT 1
    )
    -- no-mistakes-disable-next-line postgres-bounded-statements -- One topic per feed, by primary key; same gap as above.
    JOIN topics primary_topic ON primary_topic.id = primary_feed.topic_id
    WHERE item.id = ANY($1::uuid[])
      AND item.deleted_at IS NULL
      AND primary_feed.deleted_at IS NULL
      AND primary_topic.deleted_at IS NULL
      AND primary_topic.merged_into_topic_id IS NULL
  `,
    [ids],
    options,
  )
  return new Map(
    rows.map(({ feed_title, topic_name, ...item }) => [
      item.id,
      { ...item, rss_feed: { title: getFeedTitle(feed_title, topic_name) } },
    ]),
  )
}
