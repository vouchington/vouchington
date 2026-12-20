import { crawlPlayback } from '@services/crawls/embed-playback'
import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { CrawlerHtmlStructuredObject } from '@voucha/types/entities/crawl'
import { v7 as uuidv7 } from 'uuid'
import { getTestCrawlPreviousMonthInstant } from '../crawl-fixture-time.mts'

export async function insertOldInvalidCrawlForTest(
  urlId: string,
  options: { startedAt?: Date; networkError?: 'timeout' | null } = {},
): Promise<string> {
  const id = uuidv7({ msecs: (options.startedAt ?? getTestCrawlPreviousMonthInstant()).getTime() })
  await write(sql`/* insertOldInvalidCrawlForTest */
    INSERT INTO crawls (id, url_id, response_status_code, markdown, network_error)
    VALUES (${id}, ${urlId}, 500, '', ${options.networkError === undefined ? 'timeout' : options.networkError})
  `)
  return id
}

/**
 * Count crawls for a URL
 */
export async function countCrawlsForUrl(urlId: string): Promise<number> {
  const { rows } = await read<{ count: number }>(
    sql`/* countCrawlsForUrl */
    SELECT COUNT(*)::int as count
    FROM crawls
    WHERE url_id = ${urlId}
  `,
  )
  return rows[0].count
}

/**
 * Get crawl data (used after updates to refresh the object)
 */
export async function getCrawlData(urlId: string, crawlId: string): Promise<unknown> {
  const { rows } = await read(sql`/* getCrawlData */
    SELECT * FROM crawls
    WHERE url_id = ${urlId}
      AND id = ${crawlId}
  `)
  return rows[0]
}

/**
 * Check if crawl has pending embeddings
 */
export async function crawlHasPendingEmbeddings(urlId: string, crawlId: string): Promise<boolean> {
  const { rows } = await read<{
    has_pending_embeddings: boolean
  }>(sql`/* crawlHasPendingEmbeddings */
    SELECT has_pending_embeddings
    FROM crawls
    WHERE url_id = ${urlId}
      AND id = ${crawlId}
  `)
  return rows[0]?.has_pending_embeddings || false
}

/**
 * Insert a bare "just crawled" crawl row associated with a crawler — matches the shape
 * produced by the real `createCrawl` service call (hostname_crawler_configuration_id set, response_status_code
 * 200, empty markdown, no completed_at/embeddings_generated_at). Use this for tests that
 * need a freshly-created, still-pending crawl; use `insertTestCrawl` when the test needs a
 * crawl that already looks "finalized" for search.
 */
export async function insertTestCrawlPending(
  urlId: string,
  crawlerId: string,
): Promise<{ id: string }> {
  const { rows } = await write<{ id: string }>(sql`/* insertTestCrawlPending */
    INSERT INTO crawls (
      url_id,
      hostname_crawler_configuration_id,
      request_headers,
      response_headers,
      response_status_code,
      markdown
    )
    VALUES (
      ${urlId},
      ${crawlerId},
      '{}'::jsonb,
      '{}'::jsonb,
      200,
      ''
    )
    RETURNING id
  `)
  return { id: rows[0].id }
}

/**
 * Insert a test crawl
 *
 * Sets completed_at, embeddings_generated_at, and network_error to make the crawl
 * valid for search filtering by default. Pass completedAt to override the
 * completed_at timestamp (e.g. to backdate a crawl for retention-window tests),
 * and htmlSha256 to mark the crawl as having a stored HTML snapshot.
 * If id is not provided, PostgreSQL will generate a UUIDv7 automatically.
 */
export async function insertTestCrawl(data: {
  id?: string
  urlId: string
  statusCode: number
  markdown: string
  title?: string
  metaTags?: CrawlerHtmlStructuredObject
  links?: CrawlerHtmlStructuredObject
  completedAt?: Date
  htmlSha256?: Buffer
  htmlSnapshotUploadedAt?: Date
  embedMetadata?: unknown
  embedOEmbedUrl?: string | null
  embedOEmbedResolvedAt?: Date | null
}): Promise<{ id: string }> {
  const resolvedAt =
    data.embedOEmbedResolvedAt !== undefined
      ? data.embedOEmbedResolvedAt
      : data.embedMetadata === undefined || data.embedOEmbedUrl
        ? null
        : new Date()
  const query = sql`/* insertTestCrawl */ INSERT INTO crawls (
    id, url_id, response_status_code, markdown, completed_at, embeddings_generated_at,
    network_error, title, meta_tags, links, html_sha256, html_snapshot_uploaded_at,
    embed_metadata, embed_oembed_url, embed_oembed_resolved_at, playback
  ) VALUES (
    COALESCE(${data.id ?? null}::uuid, uuidv7()), ${data.urlId}, ${data.statusCode},
    ${data.markdown}, ${data.completedAt ?? new Date()}, NOW(), NULL, ${data.title ?? null},
    ${JSON.stringify(data.metaTags ?? {})}, ${JSON.stringify(data.links ?? [])},
    ${data.htmlSha256 ?? null}, ${data.htmlSnapshotUploadedAt ?? null},
    ${data.embedMetadata === undefined ? null : JSON.stringify(data.embedMetadata)},
    ${data.embedOEmbedUrl === undefined ? null : data.embedOEmbedUrl}, ${resolvedAt}, ${crawlPlayback(data.embedMetadata)}
  ) RETURNING id`
  const result = await write<{ id: string }>(query)
  return { id: result.rows[0].id }
}
