import { getMinUuidv7ForDate } from '@modules/utils'
import { getFetchRetryIntervalMs } from '@services/crawlers/fetch-retry-config'
import { URL_CRAWL_TIER_AGE_DAYS } from '@services/crawlers/url-crawl-tiers'
import type { UrlCrawlTier } from '@services/entity-relations/url-tables'
import { consumeCappedWalkPage } from './capped-walk-page.mts'
import {
  CRAWL_DISPATCH_BATCH_MAX,
  resolveCrawlDispatchPageLimits,
  type CrawlDispatchPageLimits,
} from './work-limits.mts'
import { enqueueBulkByHostname } from './dispatch-url-batches.mts'
import { peekTierFailingLane, readTierLanePage } from './dispatch-tier-sql.mts'
import type { CrawlDispatchLane, TierCrawlDispatchCursor } from '@queues/crawl-dispatch/types'

/**
 * Dispatch Tier 1 URLs that are due for crawling.
 * Tier 1: URLs referenced by entity relations with positive votes,
 * or user profile links.
 */
export const dispatchTier1CrawlUrls = (
  cursor?: TierCrawlDispatchCursor,
  saveProgress?: (cursor: TierCrawlDispatchCursor) => Promise<void>,
  limits?: CrawlDispatchPageLimits,
) => dispatchTierCrawlUrls(1, cursor, saveProgress, limits)

/** Dispatch due URLs from non-positive relations outside Tier 1. */
export const dispatchTier2CrawlUrls = (
  cursor?: TierCrawlDispatchCursor,
  saveProgress?: (cursor: TierCrawlDispatchCursor) => Promise<void>,
  limits?: CrawlDispatchPageLimits,
) => dispatchTierCrawlUrls(2, cursor, saveProgress, limits)

async function dispatchTierCrawlUrls(
  tier: UrlCrawlTier,
  cursor?: TierCrawlDispatchCursor,
  saveProgress?: (cursor: TierCrawlDispatchCursor) => Promise<void>,
  limits?: CrawlDispatchPageLimits,
) {
  const resolved = resolveCrawlDispatchPageLimits(limits)
  const sweepStartedAt = cursor?.sweepStartedAt ?? new Date().toISOString()
  let lane: CrawlDispatchLane = cursor?.lane ?? 'healthy'
  let afterId: string | undefined = cursor?.afterId
  await saveProgress?.({
    sweepStartedAt,
    ...(cursor?.lane ? { lane: cursor.lane } : {}),
    ...(cursor?.afterId ? { afterId: cursor.afterId } : {}),
  })

  const sweepMs = new Date(sweepStartedAt).getTime()
  const upperId = getMinUuidv7ForDate(new Date(sweepMs))
  const healthyCutoff = new Date(sweepMs - URL_CRAWL_TIER_AGE_DAYS[tier] * 86_400_000)
  const failingCutoff = new Date(sweepMs - getFetchRetryIntervalMs())

  let totalDispatched = 0
  let totalRawRead = 0
  let hasMore = true
  let checkFailingAfterCap = false

  while (totalRawRead < resolved.maxRows && totalDispatched < resolved.maxRows) {
    const remainingRaw = resolved.maxRows - totalRawRead
    const batchLimit = Math.min(resolved.batchSize, resolved.maxRows - totalDispatched)
    const rawLimit = Math.min(batchLimit * 2, remainingRaw, CRAWL_DISPATCH_BATCH_MAX)
    const pageParams = {
      tier,
      lane,
      upperId,
      afterId,
      cutoff: lane === 'healthy' ? healthyCutoff : failingCutoff,
      rawLimit: rawLimit + 1,
    }
    // no-mistakes-disable-next-line query-reached-per-item: bounded by max_rows_per_run visible rows across the two lanes; each page depends on the previous page's cursor and enqueue.
    const rows = await readTierLanePage(pageParams) // oxlint-disable-line no-await-in-loop -- each page advances the retained lane cursor after its enqueue succeeds

    const page = consumeCappedWalkPage(rows, batchLimit, rawLimit)
    if (page.dispatched.length > 0) {
      totalDispatched += page.dispatched.length
      // oxlint-disable-next-line no-await-in-loop -- enqueue must commit before the retained cursor advances
      await enqueueBulkByHostname(page.dispatched)
    }

    totalRawRead += page.rawRowsRead
    if (page.lastConsumed) {
      afterId = page.lastConsumed.id
      // oxlint-disable-next-line no-await-in-loop -- retained state must survive a worker restart
      await saveProgress?.({ sweepStartedAt, lane, afterId })
    }

    if (!page.laneHasMore) {
      if (lane === 'healthy') {
        lane = 'failing'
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
    const peekLimit = Math.min(resolved.batchSize, CRAWL_DISPATCH_BATCH_MAX)
    const peekRows = await peekTierFailingLane({
      tier,
      upperId,
      cutoff: failingCutoff,
      rawLimit: peekLimit + 1,
    })
    const visible = peekRows.length > peekLimit ? peekRows.slice(0, peekLimit) : peekRows
    if (visible.some(row => row.due)) {
      await saveProgress?.({ sweepStartedAt, lane: 'failing' })
    } else if (peekRows.length > peekLimit) {
      await saveProgress?.({ sweepStartedAt, lane: 'failing', afterId: visible.at(-1)!.id })
    } else {
      hasMore = false
    }
  }

  return { count: totalDispatched, hasMore }
}
