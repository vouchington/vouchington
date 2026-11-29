import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getFetchRetryIntervalMs } from '@services/crawlers/fetch-retry-config'
import { consumeCappedWalkPage } from './capped-walk-page.mts'
import {
  CRAWL_DISPATCH_BATCH_MAX,
  resolveCrawlDispatchPageLimits,
  type CrawlDispatchPageLimits,
} from './work-limits.mts'
import { enqueueBulkByHostname } from './dispatch-url-batches.mts'
import { buildTierLaneQuery } from './dispatch-tier-sql.mts'
import type { CrawlDispatchLane, TierCrawlDispatchCursor } from '@queues/crawl-dispatch/types'

const TIER_1_AGE_DAYS = 7
const TIER_2_AGE_DAYS = 30

type EligibleTierLaneRow = {
  id: string
  eligible: true
  hostname_id: string
  hostname: string
  requests_per_second_limit: number | null
}

type IneligibleTierLaneRow = {
  id: string
  eligible: false
  hostname_id: null
  hostname: null
  requests_per_second_limit: null
}

type TierLaneRow = EligibleTierLaneRow | IneligibleTierLaneRow

/**
 * Dispatch Tier 1 URLs for crawling (every 7 days).
 * Tier 1: URLs referenced by entity relations with positive votes,
 * or user profile links.
 */
export const dispatchTier1CrawlUrls = (
  cursor?: TierCrawlDispatchCursor,
  saveProgress?: (cursor: TierCrawlDispatchCursor) => Promise<void>,
  limits?: CrawlDispatchPageLimits,
) => dispatchTierCrawlUrls(1, cursor, saveProgress, limits)

/** Dispatch non-positive relation URLs outside Tier 1, with the 30-day eligibility cutoff. */
export const dispatchTier2CrawlUrls = (
  cursor?: TierCrawlDispatchCursor,
  saveProgress?: (cursor: TierCrawlDispatchCursor) => Promise<void>,
  limits?: CrawlDispatchPageLimits,
) => dispatchTierCrawlUrls(2, cursor, saveProgress, limits)

async function dispatchTierCrawlUrls(
  tier: 1 | 2,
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
  const healthyCutoff = new Date(
    sweepMs - (tier === 1 ? TIER_1_AGE_DAYS : TIER_2_AGE_DAYS) * 86_400_000,
  )
  const failingCutoff = new Date(sweepMs - getFetchRetryIntervalMs())

  let totalDispatched = 0
  let totalRawRead = 0
  let hasMore = true
  let checkFailingAfterCap = false

  while (totalRawRead < resolved.maxRows && totalDispatched < resolved.maxRows) {
    const remainingRaw = resolved.maxRows - totalRawRead
    const batchLimit = Math.min(resolved.batchSize, resolved.maxRows - totalDispatched)
    const rawLimit = Math.min(batchLimit * 2, remainingRaw, CRAWL_DISPATCH_BATCH_MAX)
    const queryStatement = buildTierLaneQuery({
      tier,
      lane,
      upperId,
      afterId,
      cutoff: lane === 'healthy' ? healthyCutoff : failingCutoff,
      rawLimit: rawLimit + 1,
    })

    const statement = sql`/* dispatchTierCrawlUrls */ `.append(queryStatement)
    // Read the writer so in-flight crawl reservations are visible immediately.
    // no-mistakes-disable-next-line query-reached-per-item: bounded by max_rows_per_run visible rows across the two lanes; each page depends on the previous page's cursor and enqueue.
    const { rows } = await write<TierLaneRow>(statement) // oxlint-disable-line no-await-in-loop -- each page advances the retained lane cursor after its enqueue succeeds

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
    const peek = await write<TierLaneRow>(
      sql`/* dispatchTierCrawlUrls */ `.append(
        buildTierLaneQuery({
          tier,
          lane: 'failing',
          upperId,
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

  return { count: totalDispatched, hasMore }
}
