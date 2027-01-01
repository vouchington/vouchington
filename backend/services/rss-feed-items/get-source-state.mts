import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { primarySourceSql } from '@modules/feed-query-builders/primary-source-sql'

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
 * items.
 */
export async function getRssFeedItemSourceState(
  id: string,
  options: QueryOptions = {},
): Promise<RssFeedItemSourceState | null> {
  // `$1` in the ranking is `id`: the statement binds no other value.
  const { rows } = await read<RssFeedItemSourceState>(
    sql`/* getRssFeedItemSourceState */
    SELECT rss_feed_items.id, primary_source.is_discoverable
    FROM rss_feed_items
    CROSS JOIN (`.append(primarySourceSql('$1')).append(sql`
    ) primary_source
    WHERE rss_feed_items.id = ${id}
      AND rss_feed_items.deleted_at IS NULL
      AND primary_source.topic_deleted_at IS NULL
      AND primary_source.merged_into_topic_id IS NULL
  `),
    options,
  )
  return rows[0] ?? null
}

/**
 * The ids `view_rss_feed_items` shows, lowercased, with the same primary source and topic condition as
 * `getRssFeedItemSourceState`. Use it to authorize a batch without planning the view.
 */
export async function getVisibleRssFeedItemIds(
  ids: string[],
  options: QueryOptions = {},
): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const { rows } = await read<{ id: string }>(
    `/* getVisibleRssFeedItemIds */
    SELECT rss_feed_items.id
    FROM rss_feed_items
    WHERE rss_feed_items.id = ANY($1::uuid[])
      AND rss_feed_items.deleted_at IS NULL
      AND EXISTS (
        SELECT 1 FROM (${primarySourceSql('rss_feed_items.id')}
        ) primary_source
        WHERE primary_source.topic_deleted_at IS NULL
          AND primary_source.merged_into_topic_id IS NULL
      )
  `,
    [ids],
    options,
  )
  return new Set(rows.map(row => row.id))
}
