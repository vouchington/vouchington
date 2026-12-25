import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

export type RssFeedItemSourceState = {
  id: string
  /** Whether the item's primary source feed is discoverable. */
  is_discoverable: boolean
}

/**
 * Whether an item is visible through `view_rss_feed_items`, and its primary feed's discoverability,
 * without planning that view: each new connection spends far more time and memory planning it than
 * running it. Use this when the caller needs none of the item's content.
 *
 * The source ranking and the topic condition match the view, so both return a row for the same
 * items: the view ranks the live source feeds first, then drops the item when the winning feed's
 * topic is deleted or merged.
 */
export async function getRssFeedItemSourceState(
  id: string,
  options: QueryOptions = {},
): Promise<RssFeedItemSourceState | null> {
  const { rows } = await read<RssFeedItemSourceState>(
    sql`/* getRssFeedItemSourceState */
    SELECT rss_feed_items.id, primary_source.is_discoverable
    FROM rss_feed_items
    CROSS JOIN (
      SELECT
        rss_feeds.is_discoverable,
        topics.deleted_at AS topic_deleted_at,
        topics.merged_into_topic_id
      -- no-mistakes-disable-next-line postgres-required-predicates: the view ranks feeds of deleted and merged topics too, then drops the item when one wins; the outer WHERE applies both predicates to the winner
      FROM rss_feed_item_sources
      JOIN rss_feeds ON rss_feeds.id = rss_feed_item_sources.rss_feed_id
      JOIN topics ON topics.id = rss_feeds.topic_id
      WHERE rss_feed_item_sources.rss_feed_item_id = ${id}
        AND rss_feeds.deleted_at IS NULL
      ORDER BY
        rss_feeds.is_enabled DESC,
        rss_feeds.is_discoverable DESC,
        topics.votes_score_sort DESC,
        rss_feed_item_sources.created_at ASC
      LIMIT 1
    ) primary_source
    WHERE rss_feed_items.id = ${id}
      AND rss_feed_items.deleted_at IS NULL
      AND primary_source.topic_deleted_at IS NULL
      AND primary_source.merged_into_topic_id IS NULL
  `,
    options,
  )
  return rows[0] ?? null
}
