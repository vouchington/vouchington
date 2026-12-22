/**
 * URLs entity helpers
 */

import { randomUUID } from 'node:crypto'
import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { isPublicHostname, normalizeUrlForUrlTable } from '@modules/utils/urls'

type InsertTestUrlDirectOptions = {
  content_type?: string
  id?: string
  preserveHttp?: boolean
}

export type TestViewHostname = {
  __entity_type: 'hostname'
  id: string
  hostname: string
  topic_id: string | null
  blocked: boolean
  crawlable: boolean | null
  should_skip_web_risk: boolean
  should_follow_link_rel: boolean | null
  votes_score_net: number
  votes_count_up: number
  votes_count_down: number
}

export type TestViewUrl = {
  __entity_type: 'url'
  id: string
  url: string
  pathname: string
  search_params: Record<string, string>
  canonical_url_id: string | null
  hostname: TestViewHostname
}

/**
 * Direct-insert replacement for the real `addUrl` service call: upserts the hostname
 * and URL rows via raw SQL (no web-risk check, crawler auto-creation, cache invalidation,
 * or entity-listener enqueue — those side effects are not exercised by test-helpers
 * consumers) and reads the row back from `view_urls` so callers get the same
 * `ViewUrl`-shaped object (`{ __entity_type, id, url, pathname, search_params,
 * canonical_url_id, hostname }`).
 */
export async function insertTestUrlDirect(
  userId: string | null,
  href: string,
  options: InsertTestUrlDirectOptions = {},
): Promise<TestViewUrl | null> {
  const normalizedUrl = normalizeUrlForUrlTable(href, {
    preserveHttp: options.preserveHttp ?? false,
  })
  if (!isPublicHostname(normalizedUrl.hostname)) return null

  const hostnameResult = await write<{ id: string }>(sql`/* insertTestUrlDirect */
    INSERT INTO url_hostnames (hostname, publicly_introduced_at)
    VALUES (${normalizedUrl.hostname}, CURRENT_TIMESTAMP)
    ON CONFLICT (hostname) DO UPDATE SET
      publicly_introduced_at = COALESCE(url_hostnames.publicly_introduced_at, EXCLUDED.publicly_introduced_at)
    RETURNING id
  `)
  const hostnameId: string = hostnameResult.rows[0].id

  let urlContentTypeId: string | null = null
  if (options.content_type) {
    const mimeType = options.content_type.toLowerCase()
    const contentTypeResult = await write<{ id: string }>(sql`/* insertTestUrlDirect */
      INSERT INTO media_types (mime_type)
      VALUES (${mimeType})
      ON CONFLICT (mime_type) DO UPDATE SET mime_type = EXCLUDED.mime_type
      RETURNING id
    `)
    urlContentTypeId = contentTypeResult.rows[0].id
  }

  const pathname = normalizedUrl.pathname
  const searchParams = Object.fromEntries(normalizedUrl.searchParams)

  const urlResult = await write<{ id: string }>(sql`/* insertTestUrlDirect */
    INSERT INTO urls (id, url, hostname_id, pathname, search_params, created_by_id, media_type_id)
    VALUES (
      COALESCE(${options.id ?? null}::uuid, uuidv7()), ${normalizedUrl.toString()}, ${hostnameId}, ${pathname},
      ${JSON.stringify(searchParams)}::jsonb, ${userId}, ${urlContentTypeId}
    )
    ON CONFLICT (url) DO UPDATE SET hostname_id = EXCLUDED.hostname_id
    RETURNING id
  `)
  const urlId: string = urlResult.rows[0].id

  const { rows } = await read<TestViewUrl>(
    sql`/* insertTestUrlDirect */ SELECT * FROM view_urls WHERE id = ${urlId}`,
  )
  return rows[0] ?? null
}

/**
 * Insert test URL and return its ID
 */
export async function insertTestUrl(options: {
  url: string
  hostnameId: string
  canonicalUrlId?: string | null
  urlContentTypeId?: string | number | null
}): Promise<string> {
  const { url, hostnameId, canonicalUrlId, urlContentTypeId } = options

  const urlObj = new URL(url)
  const pathname = urlObj.pathname
  const searchParams = Object.fromEntries(urlObj.searchParams)

  const values = sql`${url}, ${hostnameId}, ${pathname}, ${JSON.stringify(searchParams)}::jsonb`
  if (canonicalUrlId !== undefined) values.append(sql`, ${canonicalUrlId}`)
  if (urlContentTypeId !== undefined) values.append(sql`, ${urlContentTypeId}`)

  const query = sql`/* insertTestUrl */
    INSERT INTO urls (url, hostname_id, pathname, search_params`
    .append(canonicalUrlId !== undefined ? sql`, canonical_url_id` : sql``)
    .append(urlContentTypeId !== undefined ? sql`, media_type_id` : sql``)
    .append(sql`) VALUES (`)
    .append(values)
    .append(sql`) RETURNING id`)

  const result = await write<{ id: string }>(query)
  return result.rows[0].id
}

/**
 * Hard-delete a URL row by ID (for cache eviction tests)
 */
export async function hardDeleteTestUrl(urlId: string): Promise<void> {
  await write(sql`/* hardDeleteTestUrl */ DELETE FROM urls WHERE id = ${urlId}`)
}

/**
 * Create a test URL with its own unique hostname and return its ID.
 * Useful for canonical URL tests that need isolated URL rows.
 */
export async function createTestUrlWithHostname(): Promise<string> {
  const uid = randomUUID()
  const hostname = `test-${uid.slice(0, 8)}.example.com`
  const hostnameResult = await write<{ id: string }>(
    sql`/* createTestUrlWithHostname */ INSERT INTO url_hostnames (hostname, publicly_introduced_at) VALUES (${hostname}, CURRENT_TIMESTAMP) RETURNING id`,
  )
  const hostnameId: string = hostnameResult.rows[0].id
  return insertTestUrl({ url: `https://${hostname}/path`, hostnameId })
}

/**
 * Create a redirect URL row (with canonical_url_id) and return its URL string.
 * Useful for testing that crawl jobs target the canonical URL, not the redirect.
 */
export async function createTestRedirectUrl(options: {
  canonicalUrlId: string
}): Promise<{ urlString: string }> {
  const { canonicalUrlId } = options
  const uid = randomUUID()
  const hostname = `redirect-${uid.slice(0, 8)}.example.com`
  const hostnameResult = await write<{ id: string }>(
    sql`/* createTestRedirectUrl */ INSERT INTO url_hostnames (hostname, publicly_introduced_at) VALUES (${hostname}, CURRENT_TIMESTAMP) RETURNING id`,
  )
  const hostnameId: string = hostnameResult.rows[0].id
  const urlString = `https://${hostname}/path`
  await insertTestUrl({ url: urlString, hostnameId, canonicalUrlId })
  return { urlString }
}

/** Get the MIME type stored for a URL row */
export async function getTestUrlMimeType(urlId: string): Promise<string | null> {
  const result = await read<{ mime_type: string }>(
    sql`/* getTestUrlMimeType */ SELECT media_types.mime_type
      FROM urls JOIN media_types ON media_types.id = urls.media_type_id
      WHERE urls.id = ${urlId}`,
  )
  return (result.rows[0]?.mime_type as string | undefined) ?? null
}

/**
 * Get the canonical_url_id for a URL row
 */
export async function getTestUrlCanonicalId(urlId: string): Promise<string | null> {
  const result = await read<{ canonical_url_id: string | null }>(
    sql`/* getTestUrlCanonicalId */ SELECT canonical_url_id FROM urls WHERE id = ${urlId}`,
  )
  return (result.rows[0]?.canonical_url_id as string | null | undefined) ?? null
}

export async function readUrlVersionForTest(id: string) {
  const { rows } = await write<{ xmin: string; updated_at: string; mime_type: string | null }>(
    sql`/* readUrlVersionForTest */
      SELECT urls.xmin::text, urls.updated_at::text, media_types.mime_type
      FROM urls LEFT JOIN media_types ON media_types.id = urls.media_type_id
      WHERE urls.id = ${id}`,
  )
  if (!rows[0]) throw new Error('Expected a persisted URL')
  return rows[0]
}
