import type { ViewRssFeed } from '@services/rss-feeds/types'
import { proxyRssFeedCoverArt } from '@services/rss-feeds/proxy-cover-art'

export function rssFeedResponse({
  canonical_rss_feed_id: _,
  ...feed
}: ViewRssFeed & { canonical_rss_feed_id?: string | null }) {
  return proxyRssFeedCoverArt(feed)
}
