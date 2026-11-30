import { write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { HostnameCrawlerRefreshUrlCursor } from '../../queues/crawl-dispatch/types.mts'
import { getFetchRetryIntervalMs } from './fetch-retry-config.mts'
import {
  buildFailingHostnameRefreshQuery,
  buildHealthyHostnameRefreshQuery,
  getHealthyRefreshRawLimit,
} from './refresh-sql.mts'

export type CrawlerRefreshCandidateUrl = { id: string; url: string }
type HealthyRefreshWalkRow =
  | { id: string; cursor_ts: string | null; url: string; eligible: true }
  | { id: string; cursor_ts: string | null; url: null; eligible: false }
type RefreshPosition = Pick<HostnameCrawlerRefreshUrlCursor, 'afterTimestamp' | 'afterId'>

export async function readHealthyRefreshPage(
  hostname: { id: string; age_threshold_days: number },
  limit: number,
  nowMs: number,
  queryOptions: QueryOptions,
  excludeUrlIds: string[],
  after?: RefreshPosition,
): Promise<{ urls: CrawlerRefreshCandidateUrl[]; after?: RefreshPosition }> {
  if (limit === 0) return { urls: [] }
  const healthyStatement = sql`/* searchCrawlerRefreshUrlCandidatesByHostnameId */ `.append(
    buildHealthyHostnameRefreshQuery({
      hostnameId: hostname.id,
      ageThresholdDays: hostname.age_threshold_days,
      nowMs,
      limit,
      excludeUrlIds,
      after,
    }),
  )
  // Immediate retry selection must observe a reservation just written on the primary.
  const { rows: healthyWalkRows } = await write<HealthyRefreshWalkRow>(
    healthyStatement,
    undefined,
    queryOptions,
  )
  const urls: CrawlerRefreshCandidateUrl[] = []
  for (const row of healthyWalkRows) {
    if (!row.eligible) continue
    urls.push({ id: row.id, url: row.url })
    if (urls.length === limit) return { urls }
  }
  const lastRow = healthyWalkRows.at(-1)
  // A full raw page can have more rows even if every row was ineligible.
  if (
    lastRow &&
    healthyWalkRows.length === getHealthyRefreshRawLimit(limit, excludeUrlIds.length)
  ) {
    return { urls, after: { afterTimestamp: lastRow.cursor_ts, afterId: lastRow.id } }
  }
  return { urls }
}

export async function readFailingRefreshCandidates(
  hostnameId: string,
  limit: number,
  nowMs: number,
  queryOptions: QueryOptions,
  excludeUrlIds: string[],
): Promise<CrawlerRefreshCandidateUrl[]> {
  if (limit === 0) return []
  const failingStatement = sql`/* searchCrawlerRefreshFailingCandidatesByHostnameId */ `.append(
    buildFailingHostnameRefreshQuery({
      hostnameId,
      cutoff: new Date(nowMs - getFetchRetryIntervalMs()),
      limit,
      excludeUrlIds,
    }),
  )
  const { rows: failingRows } = await write<CrawlerRefreshCandidateUrl>(
    failingStatement,
    undefined,
    queryOptions,
  )
  return failingRows
}
