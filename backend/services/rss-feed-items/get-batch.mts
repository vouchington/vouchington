import type { ViewUrl } from '@services/urls/types'
import { withFeedTitles } from './with-feed-titles.mts'
import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import createError from 'http-errors'
import type { RssFeedItemRow, ViewRssFeedItem } from './types.mts'

export async function filterRssFeedItemIdsByMediaType(
  ids: string[],
  mediaType: 'article' | 'audio' | 'video',
  options: QueryOptions = {},
): Promise<Set<string>> {
  if (ids.length === 0) return new Set()

  for (const id of ids) {
    if (!isUUID(id)) {
      throw createError(422, `Invalid RSS feed item ID: ${id}`)
    }
  }

  const { rows } = await read<{ id: string }>(
    `/* filterRssFeedItemIdsByMediaType */
    SELECT id
    FROM rss_feed_items
    WHERE id = ANY($1::uuid[])
      AND deleted_at IS NULL
      AND media_type = $2`,
    [ids, mediaType],
    options,
  )
  return new Set(rows.map(row => row.id))
}

/**
 * The ids `getRssFeedItemsByIdBatch` would return a row for, lowercased, without building the rows.
 * Mirrors the row-dropping conditions of `view_rss_feed_items`: the item is live, and its primary
 * source feed exists and has a live, unmerged owning topic (required by `view_rss_feeds` through
 * `view_embedded_topics`). The primary feed is picked first, in the view's order, and only then
 * checked, so a lower-ranked feed with a live topic never stands in.
 */
export async function getViewableRssFeedItemIds(
  ids: string[],
  options: QueryOptions = {},
): Promise<Set<string>> {
  if (ids.length === 0) return new Set()

  for (const id of ids) {
    if (!isUUID(id)) {
      throw createError(422, `Invalid RSS feed item ID: ${id}`)
    }
  }

  const { rows } = await read<{ id: string }>(
    `/* getViewableRssFeedItemIds */
    SELECT rss_feed_items.id
    FROM rss_feed_items
    WHERE rss_feed_items.id = ANY($1::uuid[])
      AND rss_feed_items.deleted_at IS NULL
      -- No source feed yields NULL, which rejects the item like a dead owning topic.
      AND (
        SELECT t.deleted_at IS NULL AND t.merged_into_topic_id IS NULL
        -- no-mistakes-disable-next-line postgres-required-predicates: Rank deleted and merged topics' feeds as view_rss_feed_items does; both filters apply to the chosen feed's topic.
        FROM rss_feed_item_sources rfis
        JOIN rss_feeds rf ON rf.id = rfis.rss_feed_id
        JOIN topics t ON t.id = rf.topic_id
        WHERE rfis.rss_feed_item_id = rss_feed_items.id
          AND rf.deleted_at IS NULL
        ORDER BY
          rf.is_enabled DESC,
          rf.is_discoverable DESC,
          t.votes_score_sort DESC,
          rfis.created_at ASC
        LIMIT 1
      )`,
    [ids],
    options,
  )
  return new Set(rows.map(row => row.id))
}

export const getRssFeedItemsByIdBatch = async (
  ids: string[],
  options: QueryOptions = {},
  hosts?: Map<string, ViewUrl['hostname']>,
): Promise<Array<ViewRssFeedItem | null | undefined>> => {
  if (ids.length === 0) {
    return []
  }

  for (const id of ids) {
    if (!isUUID(id)) {
      throw createError(422, `Invalid RSS feed item ID: ${id}`)
    }
  }

  const uniqueIds = [...new Set(ids)]

  const { rows } = await read<
    RssFeedItemRow & { feed_host: ViewUrl['hostname']; site_host: ViewUrl['hostname'] | null }
  >(
    `/* getRssFeedItemsByIdBatch */
    SELECT vrfi.*, row_to_json(h) AS feed_host, row_to_json(site) AS site_host
    FROM unnest($1::uuid[]) AS requested(id)
    JOIN LATERAL (
      SELECT vrfi.*
      FROM view_rss_feed_items vrfi
      WHERE vrfi.id = requested.id
      LIMIT 1
    ) vrfi ON true
    JOIN view_url_hostnames h ON h.id = (vrfi.rss_feed->'rss_feed_url'->'hostname'->>'id')::uuid
    LEFT JOIN view_url_hostnames site ON site.id = (vrfi.rss_feed->'hostname'->>'id')::uuid
  `,
    [uniqueIds],
    options,
  )

  // Build a map of id -> row for O(1) lookups
  const rowMap = new Map<string, ViewRssFeedItem>()
  for (const { feed_host, site_host, ...row } of rows) {
    hosts?.set(feed_host.id, feed_host)
    if (site_host) hosts?.set(site_host.id, site_host)
    rowMap.set(row.id, withFeedTitles(row))
  }

  // Return results in input order with nulls for missing entries
  return ids.map(id => rowMap.get(id.toLowerCase()) ?? null)
}
