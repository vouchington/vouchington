import { enqueueBulkWebsubPings } from '@queues/rss-feeds/enqueues'
import { SEARCH_CACHE_TTL_SECONDS } from '@services/entity-cache/search-cache-ttl'
import { getPingWindowSeconds, getPublisherHubUrl } from '@services/rss-xml/websub/config'
import {
  listNewsFeedTargets,
  listPostFeedTargets,
} from '@services/rss-xml/websub/publication-targets'
import { RSS_EDGE_CACHE_TTL_SECONDS } from '@ts-shared/cache/rss-feed-params'

// The hub must not fetch a cached copy from before the change. The edge can store a feed built from
// a search result that was itself about to expire, so the two lifetimes add up.
const CLOCK_MARGIN_SECONDS = 15
const SETTLE_MS =
  (RSS_EDGE_CACHE_TTL_SECONDS + SEARCH_CACHE_TTL_SECONDS + CLOCK_MARGIN_SECONDS) * 1_000

/** Queues a hub ping for each of our feeds that shows one of these posts or news items. */
export async function enqueueWebsubPings(changed: {
  postIds: readonly string[]
  rssFeedItemIds: readonly string[]
}): Promise<void> {
  if (getPublisherHubUrl() === null) return
  const [postTargets, newsTargets] = await Promise.all([
    listPostFeedTargets(changed.postIds),
    listNewsFeedTargets(changed.rssFeedItemIds),
  ])
  const targets = [...postTargets, ...newsTargets]
  if (targets.length === 0) return
  await enqueueBulkWebsubPings(targets, {
    windowMs: getPingWindowSeconds() * 1_000,
    settleMs: SETTLE_MS,
  })
}
