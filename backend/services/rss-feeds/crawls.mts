import type { QueryOptions } from '@data-stores/psql/types'
import { read } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import { buildPageInfo, decodeScopedUuidCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import { resolveFetchOutcomeAction, type FetchOutcome } from '@services/crawls/fetch-outcome'
import { insertRssFeedCrawlAndStampState } from './fetch-state.mts'
import { updateRssFeedById, type UpdateRssFeedChanges } from './update.mts'

const MIN_RSS_HEADER_DATE_MS = Date.UTC(1970, 0, 1)
const ISO_DATE_YEAR_PATTERN = /^([+-]?\d{4,6})-\d{2}-\d{2}/
const RFC_822_DATE_YEAR_PATTERN = /^(?:[A-Za-z]{3},\s*)?\d{1,2}\s+[A-Za-z]{3}\s+(\d{4})(?:\s|$)/

type RssFeedCrawlSummary = {
  id: string
  response_code: number
  created_at: Date
}

export type PaidSafeRssFeedCrawl = RssFeedCrawlSummary

export function toPaidSafeRssFeedCrawl(crawl: RssFeedCrawlSummary): PaidSafeRssFeedCrawl {
  return { id: crawl.id, response_code: crawl.response_code, created_at: crawl.created_at }
}

export async function getLatestRssFeedCrawlForFeedWithOptions(
  rss_feed_id: string,
  options: QueryOptions & { includeFeedData: boolean },
): Promise<{
  feed_data: Record<string, unknown> | null
  feed_data_sha256: Buffer | null
} | null> {
  const feedDataColumn = options.includeFeedData ? sql`feed_data` : sql`NULL::jsonb AS feed_data`
  // Keep the feed key in the ordering so PostgreSQL walks the feed-scoped payload partial index
  // instead of scanning rss_feed_crawls_pkey backward across unrelated feeds.
  const { rows } = await read<{
    feed_data: Record<string, unknown> | null
    feed_data_sha256: Buffer | null
  }>(
    sql`/* getLatestRssFeedCrawlForFeed */ SELECT `.append(feedDataColumn)
      .append(sql`, feed_data_sha256
        FROM rss_feed_crawls
        WHERE rss_feed_id BETWEEN ${rss_feed_id} AND ${rss_feed_id}
          AND id > ${rss_feed_id} -- UUIDv7 partition pruning
          AND feed_data_sha256 IS NOT NULL
          AND feed_data IS NOT NULL
        ORDER BY rss_feed_id ASC, id DESC
        LIMIT 1`),
    options,
  )
  const row = rows[0]
  return row
    ? { feed_data: row.feed_data ?? null, feed_data_sha256: row.feed_data_sha256 ?? null }
    : null
}

function buildRssFeedMetadataChanges(
  headers: { etag: string | null; lastModified: string | null },
  currentMetadata?: { etag: string | null; lastModifiedAt: Date | null },
): UpdateRssFeedChanges {
  const changes: UpdateRssFeedChanges = {}
  if (headers.etag != null && headers.etag !== currentMetadata?.etag) changes.etag = headers.etag
  const lastModifiedAt = parseRssLastModifiedHeader(headers.lastModified)
  if (
    lastModifiedAt != null &&
    lastModifiedAt.getTime() !== currentMetadata?.lastModifiedAt?.getTime()
  ) {
    changes.last_modified_at = lastModifiedAt
  }
  return changes
}

function parseRssLastModifiedHeader(lastModified: string | null): Date | null {
  if (lastModified == null || lastModified.trim() === '') return null

  const trimmed = lastModified.trim()
  const knownYear = getKnownDateYear(trimmed)
  if (knownYear !== null && knownYear < 1970) return null

  const parsed = new Date(trimmed)
  const parsedMs = parsed.getTime()
  if (!Number.isFinite(parsedMs) || parsedMs < MIN_RSS_HEADER_DATE_MS) return null

  return parsed
}

export async function persistRssFeedCrawlAndMetadata(params: {
  rssFeedId: string
  responseCode: number
  headers: { etag: string | null; lastModified: string | null }
  feedData?: Record<string, unknown> | null
  feedDataSha256?: Buffer | null
  redirectUrlId?: string | null
  outcome?: FetchOutcome
  currentMetadata?: { etag: string | null; lastModifiedAt: Date | null }
}): Promise<void> {
  const action = resolveFetchOutcomeAction(params.outcome ?? { kind: 'content' })
  await insertRssFeedCrawlAndStampState({
    rss_feed_id: params.rssFeedId,
    response_code: params.responseCode,
    feed_data: params.feedData,
    feed_data_sha256: params.feedDataSha256,
    redirect_url_id: params.redirectUrlId,
    timestampColumn: action.timestampColumn,
  })
  if (action.timestampColumn !== 'last_fetch_succeeded_at') return
  const metadataChanges = buildRssFeedMetadataChanges(params.headers, params.currentMetadata)
  if (Object.keys(metadataChanges).length > 0) {
    await updateRssFeedById(params.rssFeedId, metadataChanges)
    return
  }
  await invalidate.rss_feeds(params.rssFeedId)
}

export type RssFeedCrawlDetail = {
  id: string
  response_code: number
  created_at: Date
  feed_data: Record<string, unknown> | null
  feed_data_sha256: Buffer | null
  redirect_url_id: string | null
}

export async function getRssFeedCrawlById(
  rssFeedId: string,
  crawlId: string,
): Promise<RssFeedCrawlDetail | null> {
  const { rows } = await read<RssFeedCrawlDetail>(
    sql`/* getRssFeedCrawlById */ SELECT id, response_code, uuid_extract_timestamp(id) AS created_at,
        feed_data, feed_data_sha256, redirect_url_id
        FROM rss_feed_crawls
        WHERE rss_feed_id = ${rssFeedId}
          AND id = ${crawlId}
        LIMIT 1`,
  )
  const row = rows[0]
  return row ? row : null
}

export async function getRssFeedCrawlSummaryById(
  rssFeedId: string,
  crawlId: string,
): Promise<RssFeedCrawlSummary | null> {
  const { rows } = await read<RssFeedCrawlSummary>(
    sql`/* getRssFeedCrawlSummaryById */ SELECT id, response_code, uuid_extract_timestamp(id) AS created_at
        FROM rss_feed_crawls
        WHERE rss_feed_id = ${rssFeedId}
          AND id = ${crawlId}
        LIMIT 1`,
  )
  return rows[0] ?? null
}

export async function searchRssFeedCrawls(
  rss_feed_id: string,
  options: { after?: string; limit?: number } & QueryOptions = {},
): Promise<{ results: RssFeedCrawlSummary[]; page_info: PageInfo }> {
  const limit = options.limit ?? 10
  const cursorScope = `rss-feed:${rss_feed_id}:crawls`
  const after = options.after
    ? decodeScopedUuidCursor(options.after, cursorScope, 'Invalid RSS feed crawl cursor')
    : null
  const query = sql`/* searchRssFeedCrawls */ SELECT id, response_code, uuid_extract_timestamp(id) AS created_at
        FROM rss_feed_crawls
        WHERE rss_feed_id BETWEEN ${rss_feed_id} AND ${rss_feed_id}
        AND id > ${rss_feed_id} -- UUIDv7 partition pruning
  `
  if (after) query.append(sql` AND id < ${after.id}`)
  // Keep the feed key in the order and cost the limit as a parameter in either plan mode.
  // This lets the partition scans merge in index order and stop at the lookahead row.
  query.append(sql`
    ORDER BY rss_feed_id ASC, id DESC LIMIT (SELECT ${limit + 1}::bigint)`)
  const { rows } = await read<RssFeedCrawlSummary>(query, options)
  const results = rows.slice(0, limit)
  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage: rows.length > limit,
      getCursor: crawl => ({ id: crawl.id, scope: cursorScope }),
    }),
  }
}

function getKnownDateYear(value: string): number | null {
  const isoYear = value.match(ISO_DATE_YEAR_PATTERN)?.[1]
  if (isoYear !== undefined) return Number.parseInt(isoYear, 10)

  const year = value.match(RFC_822_DATE_YEAR_PATTERN)?.[1]
  if (year === undefined) return null
  return Number.parseInt(year, 10)
}
