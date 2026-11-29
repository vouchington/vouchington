import { read, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import sql from 'sql-template-strings'
import { getUrlHostnameCrawlerDetailsById } from '@services/urls-hostnames'
import { getFetchRetryIntervalMs } from './fetch-retry-config.mts'
import { getOrCreateCrawlerForHostname } from './get-or-create.mts'
import { getRetryCrawlUrlCount } from './refresh-limits.mts'
import {
  buildFailingHostnameRefreshQuery,
  buildHealthyHostnameRefreshQuery,
  CRAWLER_REFRESH_CANDIDATE_HARD_MAX,
} from './refresh-sql.mts'

export type HostnameCrawlerRefreshCursor = { sweepStartedAt: string; afterId?: string }

type CrawlerRefreshCandidateUrl = { id: string; url: string }
type HealthyRefreshWalkRow =
  | { id: string; url: string; eligible: true }
  | { id: string; url: null; eligible: false }
type HostnameCrawlerDetails = NonNullable<
  Awaited<ReturnType<typeof getUrlHostnameCrawlerDetailsById>>
>

function isTimestampInFuture(value: Date | null | undefined, nowMs: number): boolean {
  return value != null && value.getTime() > nowMs
}

function isHostnameRefreshEligible(
  hostname: HostnameCrawlerDetails | null,
  nowMs: number,
): hostname is HostnameCrawlerDetails {
  return (
    hostname != null &&
    !hostname.is_blocked &&
    hostname.is_crawlable &&
    !isTimestampInFuture(hostname.network_backoff_ends_at, nowMs) &&
    !isTimestampInFuture(hostname.rate_limit_ends_at, nowMs)
  )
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
  if (!isHostnameRefreshEligible(hostname, nowMs)) return []

  return selectCrawlerRefreshUrlCandidates(
    hostname,
    boundedLimit,
    nowMs,
    queryOptions,
    excludeUrlIds,
  )
}

async function selectCrawlerRefreshUrlCandidates(
  hostname: HostnameCrawlerDetails,
  boundedLimit: number,
  nowMs: number,
  queryOptions: QueryOptions,
  excludeUrlIds: string[],
): Promise<CrawlerRefreshCandidateUrl[]> {
  const healthyStatement = sql`/* searchCrawlerRefreshUrlCandidatesByHostnameId */ `.append(
    buildHealthyHostnameRefreshQuery({
      hostnameId: hostname.id,
      ageThresholdDays: hostname.age_threshold_days,
      nowMs,
      limit: boundedLimit,
      excludeUrlIds,
    }),
  )
  // Immediate retry selection must observe a reservation just written on the primary.
  const { rows: healthyWalkRows } = await write<HealthyRefreshWalkRow>(
    healthyStatement,
    undefined,
    queryOptions,
  )
  const healthyRows: CrawlerRefreshCandidateUrl[] = []
  for (const row of healthyWalkRows) {
    if (!row.eligible) continue
    healthyRows.push({ id: row.id, url: row.url })
    if (healthyRows.length >= boundedLimit) break
  }
  if (healthyRows.length >= boundedLimit) return healthyRows

  const failingCutoff = new Date(nowMs - getFetchRetryIntervalMs())
  const failingStatement = sql`/* searchCrawlerRefreshFailingCandidatesByHostnameId */ `.append(
    buildFailingHostnameRefreshQuery({
      hostnameId: hostname.id,
      cutoff: failingCutoff,
      limit: boundedLimit - healthyRows.length,
      excludeUrlIds,
    }),
  )
  const { rows: failingRows } = await write<CrawlerRefreshCandidateUrl>(
    failingStatement,
    undefined,
    queryOptions,
  )
  return [...healthyRows, ...failingRows]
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
  const hostname = await getUrlHostnameCrawlerDetailsById(hostnameId, { readOnly: false })
  if (!isHostnameRefreshEligible(hostname, nowMs)) {
    return {
      hostname_id: hostnameId,
      hostname_crawler_configuration_id: null,
      urls_considered: 0,
      urls_selected_for_crawl: 0,
      url_ids_to_crawl: [],
    }
  }

  const crawler = await getOrCreateCrawlerForHostname(null, hostname.id)
  const boundedLimit = Math.min(
    Math.max(0, Math.trunc(getRetryCrawlUrlCount())),
    CRAWLER_REFRESH_CANDIDATE_HARD_MAX,
  )
  const urls =
    boundedLimit === 0
      ? []
      : await selectCrawlerRefreshUrlCandidates(hostname, boundedLimit, nowMs, {}, [])
  const urlIdsToCrawl = urls.length < 2 ? [] : urls.map(url => url.id)
  return {
    hostname_id: hostnameId,
    hostname_crawler_configuration_id: crawler.id,
    urls_considered: urls.length,
    urls_selected_for_crawl: urlIdsToCrawl.length,
    url_ids_to_crawl: urlIdsToCrawl,
  }
}
