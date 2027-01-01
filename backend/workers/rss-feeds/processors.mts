import { enqueueBulkFetchRssFeeds, enqueueBulkWebsubRequests } from '@queues/rss-feeds/enqueues'
import { TIER_PRIORITY } from '@queues/rss-feeds/config'
import { getFetchRetryIntervalMs } from '@services/crawlers/fetch-retry-config'
import {
  FAILING_DISPATCH_LANE,
  fetchRssFeed,
  getRssFeedsToFetch,
  getTierSlaMs,
  type RssFeedDispatchCursor,
  type RssFeedCrawlTier,
} from '@services/rss-feeds'
import {
  getDueWebsubSubscriptionIds,
  getWebsubNumber,
  isWebsubEnabled,
} from '@services/rss-feeds/websub/index'

export async function processRssFeedsDispatcher(page?: {
  cursor?: RssFeedDispatchCursor
  asOf: Date
  limit: number
  rawBudget: number
}): Promise<{ count: number; rawRowsRead: number; nextCursor?: RssFeedDispatchCursor }> {
  const result = await getRssFeedsToFetch(
    page
      ? { limit: page.limit, rawBudget: page.rawBudget, cursor: page.cursor, asOf: page.asOf }
      : {},
  )
  const feeds = result.feeds

  // Group feeds by (tier, ttl) so each group shares one priority value and TTL.
  // Backfill feeds use ttl=undefined so the worker does not reapply the full tier SLA check.
  const groups = new Map<string, { tier: number; ttl: number | undefined; ids: string[] }>()

  for (const feed of feeds) {
    const tier = feed.crawl_tier >= 1 && feed.crawl_tier <= 5 ? feed.crawl_tier : 5
    const ttl =
      feed.dispatch_lane === FAILING_DISPATCH_LANE
        ? getFetchRetryIntervalMs()
        : feed.priority_group === 2
          ? undefined
          : getTierSlaMs(tier as RssFeedCrawlTier)
    const key = `${tier}:${ttl ?? 'none'}`

    const group = groups.get(key)
    if (group) {
      group.ids.push(feed.id)
    } else {
      groups.set(key, { tier, ttl, ids: [feed.id] })
    }
  }

  await Promise.all(
    Array.from(groups.values()).map(({ tier, ttl, ids }) =>
      enqueueBulkFetchRssFeeds(ids, {
        priority: TIER_PRIORITY[tier] ?? TIER_PRIORITY[5],
        ttl,
      }),
    ),
  )

  return {
    count: feeds.length,
    rawRowsRead: result.rawRowsRead,
    ...(result.nextCursor && { nextCursor: result.nextCursor }),
  }
}

export async function processFetchRssFeed(
  rssFeedId: string,
  ttl?: number,
  options?: { isFinalAttempt?: boolean },
): Promise<{ rss_feed_id: string; item_count: number }> {
  const items = await fetchRssFeed(rssFeedId, ttl, null, 0, {}, options)
  return { rss_feed_id: rssFeedId, item_count: items.length }
}

/**
 * Queues one page of due subscription requests. Each request moves its own due time, so the next run
 * reads the rows after these.
 */
export async function processWebsubDispatcher(): Promise<{ count: number }> {
  if (!isWebsubEnabled()) return { count: 0 }
  const ids = await getDueWebsubSubscriptionIds(getWebsubNumber('sweep_batch_size'))
  if (ids.length > 0) await enqueueBulkWebsubRequests(ids)
  return { count: ids.length }
}
