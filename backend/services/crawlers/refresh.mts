import { read, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import sql from 'sql-template-strings'
import { getUrlHostnameCrawlerDetailsById } from '@services/urls-hostnames'
import { getFetchRetryIntervalMs } from './fetch-retry-config.mts'
import { getOrCreateCrawlerForHostname } from './get-or-create.mts'
import { getRetryCrawlUrlCount } from './refresh-limits.mts'

export type HostnameCrawlerRefreshCursor = { sweepStartedAt: string; afterId?: string }

type CrawlerRefreshCandidateUrl = { id: string; url: string }

const CRAWLER_REFRESH_CANDIDATE_HARD_MAX = 20

function isTimestampInFuture(value: Date | null | undefined, nowMs: number): boolean {
  return value != null && value.getTime() > nowMs
}

export const searchHostnameIdsNeedingCrawlerRefresh = async (
  limit: number,
  queryOptions: QueryOptions = {},
  hostnameId?: string,
  cursor?: HostnameCrawlerRefreshCursor,
): Promise<string[]> => {
  const query = sql`/* searchHostnameIdsNeedingCrawlerRefresh */
    SELECT h.id
    FROM url_hostnames h
    WHERE NOT h.is_blocked
      AND h.is_crawlable
      AND (h.rate_limit_ends_at IS NULL OR h.rate_limit_ends_at <= CURRENT_TIMESTAMP)
  `
  if (hostnameId) query.append(sql` AND h.id = ${hostnameId}::uuid`)
  if (cursor?.afterId) query.append(sql` AND h.id > ${cursor.afterId}::uuid`)
  const sweepStartedAt = cursor?.sweepStartedAt ?? new Date().toISOString()
  if (cursor) {
    const sweepMaxId = getMaxUuidv7ForDate(new Date(sweepStartedAt))
    query.append(sql` AND h.id <= ${sweepMaxId}::uuid`)
  }
  query.append(sql`
    AND NOT EXISTS (
      SELECT 1 FROM hostname_crawler_configurations existing_crawler
      WHERE existing_crawler.hostname_id = h.id
        AND existing_crawler.deleted_at IS NULL
        AND existing_crawler.updated_at >= date_trunc('week', ${sweepStartedAt}::timestamptz)
    )
    ORDER BY h.id ASC
    LIMIT ${limit}
  `)
  const { rows } = await read<{ id: string }>(query, undefined, queryOptions)
  return rows.map(row => row.id)
}

export const searchCrawlerRefreshUrlCandidatesByHostnameId = async (
  hostnameId: string,
  limit: number = 3,
  queryOptions: QueryOptions = {},
  excludeUrlIds: string[] = [],
): Promise<CrawlerRefreshCandidateUrl[]> => {
  const boundedLimit = Math.min(Math.max(0, Math.trunc(limit)), CRAWLER_REFRESH_CANDIDATE_HARD_MAX)
  if (boundedLimit === 0) return []

  const nowMs = Date.now()
  // Immediate retry selection must observe a reservation or rate limit just written on the primary.
  const hostname = await getUrlHostnameCrawlerDetailsById(hostnameId, {
    ...queryOptions,
    readOnly: false,
  })
  if (
    !hostname ||
    hostname.is_blocked ||
    !hostname.is_crawlable ||
    isTimestampInFuture(hostname.network_backoff_ends_at, nowMs) ||
    isTimestampInFuture(hostname.rate_limit_ends_at, nowMs)
  ) {
    return []
  }

  const healthyCutoff = new Date(nowMs - hostname.age_threshold_days * 86_400_000)
  const healthyRows = await selectHostnameRefreshLane(
    'healthy',
    hostnameId,
    healthyCutoff,
    boundedLimit,
    excludeUrlIds,
    queryOptions,
  )
  if (healthyRows.length >= boundedLimit) return healthyRows

  const failingCutoff = new Date(nowMs - getFetchRetryIntervalMs())
  const failingRows = await selectHostnameRefreshLane(
    'failing',
    hostnameId,
    failingCutoff,
    boundedLimit - healthyRows.length,
    excludeUrlIds,
    queryOptions,
  )
  return [...healthyRows, ...failingRows]
}

async function selectHostnameRefreshLane(
  lane: 'healthy' | 'failing',
  hostnameId: string,
  cutoff: Date,
  limit: number,
  excludeUrlIds: string[],
  queryOptions: QueryOptions,
): Promise<CrawlerRefreshCandidateUrl[]> {
  const isHealthy = lane === 'healthy'
  const query = isHealthy
    ? sql`/* searchCrawlerRefreshUrlCandidatesByHostnameId */
        WITH bounded_walk AS NOT MATERIALIZED (
          SELECT s.url_id, COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) AS sort_key
          FROM url_crawl_states s
          WHERE s.hostname_id = ${hostnameId}::uuid
            AND (s.last_fetch_failed_at IS NULL OR s.last_fetch_failed_at < s.last_fetch_succeeded_at)
            AND COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) <= ${cutoff}::timestamptz`
    : sql`/* searchCrawlerRefreshFailingCandidatesByHostnameId */
        WITH bounded_walk AS NOT MATERIALIZED (
          SELECT s.url_id, s.last_fetch_failed_at AS sort_key
          FROM url_crawl_states s
          WHERE s.hostname_id = ${hostnameId}::uuid
            AND s.last_fetch_failed_at IS NOT NULL
            AND (s.last_fetch_succeeded_at IS NULL OR s.last_fetch_failed_at >= s.last_fetch_succeeded_at)
            AND s.last_fetch_failed_at <= ${cutoff}::timestamptz`
  if (excludeUrlIds.length > 0) {
    query.append(sql` AND NOT (s.url_id = ANY(${excludeUrlIds}::uuid[]))`)
  }
  query.append(
    isHealthy
      ? sql` ORDER BY COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) ASC, s.url_id ASC`
      : sql` ORDER BY s.last_fetch_failed_at ASC, s.url_id ASC`,
  )
  query.append(sql`
      LIMIT LEAST(${limit}::int, ${CRAWLER_REFRESH_CANDIDATE_HARD_MAX}::int)
    )
    SELECT bw.url_id AS id, u.url
    FROM bounded_walk bw
    JOIN LATERAL (
      SELECT id, url FROM urls WHERE id = bw.url_id AND hostname_id = ${hostnameId}::uuid LIMIT 1
    ) u ON TRUE
    ORDER BY bw.sort_key ASC, bw.url_id ASC`)

  // Immediate retry selection must observe a reservation just written on the primary.
  const { rows } = await write<CrawlerRefreshCandidateUrl>(query, undefined, queryOptions)
  return rows
}

type RefreshHostnameCrawlerResult = {
  hostname_id: string
  hostname_crawler_configuration_id: string | null
  urls_considered: number
  urls_selected_for_crawl: number
  url_ids_to_crawl: string[]
}

export async function refreshHostnameCrawler(
  hostnameId: string,
): Promise<RefreshHostnameCrawlerResult> {
  const nowMs = Date.now()
  const hostname = await getUrlHostnameCrawlerDetailsById(hostnameId)
  if (
    !hostname ||
    hostname.is_blocked ||
    !hostname.is_crawlable ||
    isTimestampInFuture(hostname.network_backoff_ends_at, nowMs) ||
    isTimestampInFuture(hostname.rate_limit_ends_at, nowMs)
  ) {
    return {
      hostname_id: hostnameId,
      hostname_crawler_configuration_id: null,
      urls_considered: 0,
      urls_selected_for_crawl: 0,
      url_ids_to_crawl: [],
    }
  }

  const crawler = await getOrCreateCrawlerForHostname(null, hostname.id)
  const urls = await searchCrawlerRefreshUrlCandidatesByHostnameId(
    hostnameId,
    getRetryCrawlUrlCount(),
  )
  const urlIdsToCrawl = urls.length < 2 ? [] : urls.map(url => url.id)
  return {
    hostname_id: hostnameId,
    hostname_crawler_configuration_id: crawler.id,
    urls_considered: urls.length,
    urls_selected_for_crawl: urlIdsToCrawl.length,
    url_ids_to_crawl: urlIdsToCrawl,
  }
}
