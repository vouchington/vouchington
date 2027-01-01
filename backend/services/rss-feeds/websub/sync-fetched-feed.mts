import type { CrawlerRssResult } from '@services/crawler-rss/types'
import { isWebsubEnabled } from './config.mts'
import { discoverWebsubHub } from './discover-hub.mts'
import { syncWebsubSubscription } from './subscriptions.mts'

/** Stores the hub that a fetched feed advertises, or forgets the one it stopped advertising. */
export async function syncWebsubFromFetchedFeed(input: {
  rssFeedId: string
  feedUrl: string
  data: Pick<CrawlerRssResult, 'headers' | 'responseCode'>
  feed: Parameters<typeof discoverWebsubHub>[0]['feed']
}): Promise<void> {
  if (!isWebsubEnabled()) return
  const { rssFeedId, feedUrl, data, feed } = input
  const hub = discoverWebsubHub({ feedUrl, linkHeader: data.headers.link, feed })
  await syncWebsubSubscription(rssFeedId, hub, { isNotModified: data.responseCode === 304 })
}
