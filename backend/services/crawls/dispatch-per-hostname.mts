import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { enqueueBulkCrawlUrls } from '@queues/crawler/enqueues'
import { getFetchRetryIntervalMs } from '@services/crawlers/fetch-retry-config'
import { getUrlHostnameCrawlerDetailsById } from '@services/urls-hostnames'
import { computeHostnameRateLimitMs } from '@services/urls-domains-robots'
import { CRAWLER_USER_AGENT } from '@voucha/config'
import onError from '@modules/on-error'
import { consumeCappedWalkPage } from './capped-walk-page.mts'
import {
  CRAWL_DISPATCH_BATCH_MAX,
  resolveCrawlDispatchPageLimits,
  type CrawlDispatchPageLimits,
} from './work-limits.mts'
import { buildPerHostnameLaneQuery } from './dispatch-per-hostname-sql.mts'
import type { CrawlDispatchCursor, CrawlDispatchLane } from '@queues/crawl-dispatch/types'

type PerHostnameLaneRow = { id: string; cursor_ts: string | null; eligible: boolean }
type HostnameCrawlerDetails = Awaited<ReturnType<typeof getUrlHostnameCrawlerDetailsById>>

function isTimestampInFuture(value: Date | null | undefined, nowMs: number): boolean {
  return value != null && value.getTime() > nowMs
}

function isHostnameDispatchEligible(
  hostname: HostnameCrawlerDetails,
  nowMs: number,
): hostname is NonNullable<HostnameCrawlerDetails> {
  return (
    hostname != null &&
    hostname.is_crawlable &&
    !hostname.is_blocked &&
    !isTimestampInFuture(hostname.network_backoff_ends_at, nowMs) &&
    !isTimestampInFuture(hostname.rate_limit_ends_at, nowMs)
  )
}

/**
 * Given a hostname ID, dispatch a bounded page of URLs that need crawling.
 * Walks healthy due URLs first (per-hostname age_threshold_days), then due failing URLs
 * (shared retry_interval_ms), reading each lane in one statement with an eligible flag.
 */
export const dispatchCrawlUrlsPerHostname = async (
  hostnameId: string,
  cursor?: CrawlDispatchCursor,
  saveProgress?: (cursor: CrawlDispatchCursor) => Promise<void>,
  limits?: CrawlDispatchPageLimits,
) => {
  const resolved = resolveCrawlDispatchPageLimits(limits)
  const sweepStartedAt = cursor?.sweepStartedAt ?? new Date().toISOString()
  let lane: CrawlDispatchLane = cursor?.lane ?? 'healthy'
  let afterTimestamp: string | null | undefined = cursor?.afterTimestamp
  let afterId: string | undefined = cursor?.afterId
  await saveProgress?.({
    sweepStartedAt,
    ...(cursor?.lane ? { lane: cursor.lane } : {}),
    ...(cursor?.afterTimestamp !== undefined ? { afterTimestamp: cursor.afterTimestamp } : {}),
    ...(cursor?.afterId ? { afterId: cursor.afterId } : {}),
  })

  const nowMs = Date.now()
  const hostname = await getUrlHostnameCrawlerDetailsById(hostnameId, { readOnly: false })
  if (!isHostnameDispatchEligible(hostname, nowMs)) return { count: 0, hasMore: false }

  const sweepMs = new Date(sweepStartedAt).getTime()
  const healthyCutoff = new Date(sweepMs - hostname.age_threshold_days * 86_400_000)
  const failingCutoff = new Date(sweepMs - getFetchRetryIntervalMs())

  let rateLimitMs: number | undefined
  try {
    rateLimitMs = await computeHostnameRateLimitMs(
      hostname.hostname,
      hostname.requests_per_second_limit,
      CRAWLER_USER_AGENT,
    )
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }

  let totalDispatched = 0
  let totalRawRead = 0
  let hasMore = true
  let checkFailingAfterCap = false

  while (totalRawRead < resolved.maxRows && totalDispatched < resolved.maxRows) {
    const remainingRaw = resolved.maxRows - totalRawRead
    const batchLimit = Math.min(resolved.batchSize, resolved.maxRows - totalDispatched)
    const rawLimit = Math.min(batchLimit * 2, remainingRaw, CRAWL_DISPATCH_BATCH_MAX)
    const query = buildPerHostnameLaneQuery({
      hostnameId,
      lane,
      cutoff: lane === 'healthy' ? healthyCutoff : failingCutoff,
      afterTimestamp,
      afterId,
      rawLimit: rawLimit + 1,
    })
    const statement = sql`/* dispatchCrawlUrlsPerHostname */ `.append(query)
    // no-mistakes-disable-next-line query-reached-per-item: bounded by max_rows_per_run visible rows across the two lanes; each page depends on the previous page's cursor and enqueue.
    const { rows } = await write<PerHostnameLaneRow>(statement) // oxlint-disable-line no-await-in-loop -- each page advances the retained lane cursor after its enqueue succeeds

    const page = consumeCappedWalkPage(rows, batchLimit, rawLimit)
    if (page.rawRowsRead > 0 && page.dispatched.length === 0) {
      // If the hostname became rate-limited, backed off, blocked, or disabled mid-run, stop
      // without advancing the cursor or crawl_swept_at so remaining rows stay due on recovery.
      // oxlint-disable-next-line no-await-in-loop -- only runs when an entire page is ineligible
      const currentHostname = await getUrlHostnameCrawlerDetailsById(hostnameId, {
        readOnly: false,
      })
      if (!isHostnameDispatchEligible(currentHostname, Date.now())) {
        return { count: totalDispatched, hasMore: false }
      }
    }
    if (page.dispatched.length > 0) {
      totalDispatched += page.dispatched.length
      // oxlint-disable-next-line no-await-in-loop -- enqueue must commit before the retained cursor advances
      await enqueueBulkCrawlUrls(
        page.dispatched.map(row => ({ urlId: row.id })),
        { hostnameId, rateLimitMs },
      )
    }

    totalRawRead += page.rawRowsRead
    if (page.lastConsumed) {
      afterTimestamp = page.lastConsumed.cursor_ts
      afterId = page.lastConsumed.id
      // oxlint-disable-next-line no-await-in-loop -- retained state must survive a worker restart
      await saveProgress?.({ sweepStartedAt, lane, afterTimestamp, afterId })
    }

    if (!page.laneHasMore) {
      if (lane === 'healthy') {
        lane = 'failing'
        afterTimestamp = undefined
        afterId = undefined
        if (totalRawRead >= resolved.maxRows || totalDispatched >= resolved.maxRows) {
          checkFailingAfterCap = true
          break
        }
        // oxlint-disable-next-line no-await-in-loop -- retained lane transition must survive restart
        await saveProgress?.({ sweepStartedAt, lane })
        continue
      }
      hasMore = false
      break
    }
  }

  if (checkFailingAfterCap) {
    const peek = await write<PerHostnameLaneRow>(
      sql`/* dispatchCrawlUrlsPerHostname */ `.append(
        buildPerHostnameLaneQuery({
          hostnameId,
          lane: 'failing',
          cutoff: failingCutoff,
          rawLimit: 1,
        }),
      ),
    )
    if (peek.rows.length === 0) {
      hasMore = false
    } else {
      await saveProgress?.({ sweepStartedAt, lane: 'failing' })
    }
  }

  if (!hasMore) {
    await write(sql`/* completeHostnameCrawlSweep */
      UPDATE url_hostnames
      SET crawl_swept_at = GREATEST(crawl_swept_at, ${sweepStartedAt}::timestamptz)
      WHERE id = ${hostnameId}::uuid
        AND is_crawlable AND NOT is_blocked
        AND (network_backoff_ends_at IS NULL OR network_backoff_ends_at <= CURRENT_TIMESTAMP)
        AND (rate_limit_ends_at IS NULL OR rate_limit_ends_at <= CURRENT_TIMESTAMP)
        AND crawl_policy_changed_at <= ${sweepStartedAt}::timestamptz
    `)
  }
  return { count: totalDispatched, hasMore }
}
