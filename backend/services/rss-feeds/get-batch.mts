import type { ViewHostname } from '@services/urls-hostnames/types'
import { withFeedTitle } from '@ts-shared/utils/source-topic-name'
import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import createError from 'http-errors'
import type { RssFeedRow, ViewRssFeed } from './types.mts'

export async function filterRssFeedIdsByFeedType(
  ids: string[],
  feedType: 'article' | 'podcast' | 'video' | 'mixed',
  options: QueryOptions = {},
): Promise<Set<string>> {
  if (ids.length === 0) return new Set()

  for (const id of ids) {
    if (!isUUID(id)) {
      throw createError(422, `Invalid RSS feed ID: ${id}`)
    }
  }

  const { rows } = await read<{ id: string }>(
    `/* filterRssFeedIdsByFeedType */
    SELECT id
    FROM rss_feeds
    WHERE id = ANY($1::uuid[])
      AND deleted_at IS NULL
      AND feed_type = $2`,
    [ids, feedType],
    options,
  )
  return new Set(rows.map(row => row.id))
}

export const getRssFeedsByIdBatch = async (
  ids: string[],
  options: QueryOptions = {},
  {
    excludeDeleted = false,
    hosts,
  }: { excludeDeleted?: boolean; hosts?: Map<string, ViewHostname> } = {},
): Promise<Array<ViewRssFeed | null | undefined>> => {
  if (ids.length === 0) {
    return []
  }

  // Validate all inputs are UUIDs
  for (const id of ids) {
    if (!isUUID(id)) {
      throw createError(422, `Invalid RSS feed ID: ${id}`)
    }
  }

  const uniqueIds = [...new Set(ids)]

  const { rows } = await read<
    RssFeedRow & { feed_host: ViewHostname; site_host: ViewHostname | null }
  >(
    `/* getRssFeedsByIdBatch */
    SELECT vrf.*, row_to_json(h) AS feed_host, row_to_json(site) AS site_host
    FROM unnest($1::uuid[]) AS requested(id)
    ${excludeDeleted ? 'JOIN rss_feeds rf ON rf.id = requested.id AND rf.deleted_at IS NULL' : ''}
    JOIN LATERAL (
      SELECT vrf.*
      FROM view_rss_feeds vrf
      WHERE vrf.id = requested.id
      LIMIT 1
    ) vrf ON true
    JOIN view_url_hostnames h ON h.id = (vrf.rss_feed_url->'hostname'->>'id')::uuid
    LEFT JOIN view_url_hostnames site ON site.id = (vrf.hostname->>'id')::uuid
  `,
    [uniqueIds],
    options,
  )

  const rowMap = new Map<string, ViewRssFeed>()
  for (const { feed_host, site_host, ...row } of rows) {
    hosts?.set(feed_host.id, feed_host)
    if (site_host) hosts?.set(site_host.id, site_host)
    rowMap.set(row.id, withFeedTitle(row))
  }

  return ids.map(id => rowMap.get(id) ?? null)
}
