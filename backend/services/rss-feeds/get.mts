import type { ViewHostname } from '@services/urls-hostnames/types'
import { withFeedTitle } from '@ts-shared/utils/source-topic-name'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { RssFeedRow } from './types.mts'

export const getRssFeedById = async (id: string, hosts?: Map<string, ViewHostname>) => {
  const { rows } = await read<
    RssFeedRow & {
      feed_host: ViewHostname
      site_host: ViewHostname | null
      canonical_rss_feed_id: string | null
    }
  >(sql`/* getRssFeedById */
    SELECT feed.*, row_to_json(h) AS feed_host, row_to_json(site) AS site_host
    FROM view_rss_feeds feed
    JOIN view_url_hostnames h ON h.id = (feed.rss_feed_url->'hostname'->>'id')::uuid
    LEFT JOIN view_url_hostnames site ON site.id = (feed.hostname->>'id')::uuid
    WHERE feed.id = ${id}
  `)
  if (!rows[0]) return null
  const { feed_host, site_host, ...feed } = rows[0]
  hosts?.set(feed_host.id, feed_host)
  if (site_host) hosts?.set(site_host.id, site_host)
  return withFeedTitle(feed)
}

export async function getRssFeedByTopicId(
  topicId: string,
): Promise<{ id: string; title: string | null } | null> {
  const { rows } = await read<{ id: string; title: string | null }>(sql`/* getRssFeedByTopicId */
    SELECT id, title FROM rss_feeds
    WHERE topic_id = ${topicId}
      AND deleted_at IS NULL
    LIMIT 1
  `)
  return rows[0] ?? null
}

export async function getRssFeedByUrlId(urlId: string): Promise<{ id: string } | null> {
  const { rows } = await read<{ id: string }>(sql`/* getRssFeedByUrlId */
    SELECT id FROM rss_feeds
    WHERE rss_feed_url_id = ${urlId}
      AND deleted_at IS NULL
    LIMIT 1
  `)
  return (rows[0] as { id: string } | undefined) ?? null
}

export async function getRssFeedByArticleUrlId(urlId: string): Promise<{ id: string } | null> {
  const { rows } = await read<{ id: string }>(sql`/* getRssFeedByArticleUrlId */
    SELECT rfis.rss_feed_id AS id
    FROM rss_feed_items rfi
    INNER JOIN rss_feed_item_sources rfis ON rfis.rss_feed_item_id = rfi.id
    INNER JOIN rss_feeds rf ON rf.id = rfis.rss_feed_id
    WHERE rfi.url_id = ${urlId}
      AND rfi.deleted_at IS NULL
      AND rf.deleted_at IS NULL
    ORDER BY rfi.published_at DESC NULLS LAST, rfi.id DESC
    LIMIT 1
  `)
  return (rows[0] as { id: string } | undefined) ?? null
}
