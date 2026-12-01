import { read } from '@data-stores/psql'
import { isUUID } from '@modules/utils'
import { validateRssFeedUrl } from './validate-rss-feed-url.mts'

export type CanonicalRssFeed = { id: string }

type UrlEntry = { value: string; order: number; priority: number }

/**
 * RSS feed id or feed URL in one statement, returning the canonical feed's id: one hop from a
 * duplicate to its canonical feed, ignoring a deleted canonical. A feed URL is normalized as the
 * URL table stores it, and `http` is also tried as `https`, which loses to an exact match. A value
 * that names no live feed is null.
 */
export async function getCanonicalRssFeedsByAnyBatch(
  references: readonly string[],
): Promise<Array<CanonicalRssFeed | null>> {
  const ids: string[] = []
  const idOrders: number[] = []
  const urls: UrlEntry[] = []
  for (const [order, reference] of references.entries()) {
    const trimmed = reference.trim()
    if (!trimmed) continue
    if (isUUID(trimmed)) {
      ids.push(trimmed.toLowerCase())
      idOrders.push(order)
      continue
    }
    const validated = validateRssFeedUrl(trimmed)
    if (!validated.valid) continue
    urls.push({ value: validated.canonicalUrl, order, priority: 0 })
    if (validated.canonicalUrl.startsWith('http://')) {
      const httpsFallback = validateRssFeedUrl(
        validated.canonicalUrl.replace(/^http:\/\//, 'https://'),
      )
      if (httpsFallback.valid) {
        urls.push({ value: httpsFallback.canonicalUrl, order, priority: 1 })
      }
    }
  }
  if (ids.length + urls.length === 0) return references.map(() => null)
  const { rows } = await read<{ id: string; input_order: number }>(
    `/* getCanonicalRssFeedsByAnyBatch */
    WITH id_input AS (
      SELECT unnest($1::uuid[]) AS id, unnest($2::int[]) AS input_order
    ),
    url_input AS (
      SELECT unnest($3::text[]) AS url,
             unnest($4::int[]) AS input_order,
             unnest($5::int[]) AS priority
    ),
    id_hits AS (
      SELECT COALESCE(canonical.id, feed.id) AS id, id_input.input_order, 0 AS priority
      FROM rss_feeds feed
      LEFT JOIN rss_feeds canonical
        ON canonical.id = feed.canonical_rss_feed_id AND canonical.deleted_at IS NULL
      JOIN id_input ON feed.id = id_input.id
      WHERE feed.deleted_at IS NULL
    ),
    url_hits AS (
      SELECT COALESCE(canonical.id, feed.id) AS id, url_input.input_order, url_input.priority
      FROM rss_feeds feed
      JOIN urls url ON url.id = feed.rss_feed_url_id
      LEFT JOIN rss_feeds canonical
        ON canonical.id = feed.canonical_rss_feed_id AND canonical.deleted_at IS NULL
      JOIN url_input ON url.url = url_input.url
      WHERE feed.deleted_at IS NULL
    )
    SELECT DISTINCT ON (input_order) id, input_order
    FROM (
      SELECT id, input_order, priority FROM id_hits
      UNION ALL
      SELECT id, input_order, priority FROM url_hits
    ) hits
    ORDER BY input_order, priority, id`,
    [
      ids,
      idOrders,
      urls.map(entry => entry.value),
      urls.map(entry => entry.order),
      urls.map(entry => entry.priority),
    ],
  )
  const byOrder = new Map(rows.map(row => [row.input_order, { id: row.id }]))
  return references.map((_reference, order) => byOrder.get(order) ?? null)
}
