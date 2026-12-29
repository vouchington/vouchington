import type { ViewRssFeedItem } from '@services/rss-feed-items/types'
import type { ViewRssFeed } from '@services/rss-feeds/types'
import { proxyRssFeedCoverArt } from '@services/rss-feeds/proxy-cover-art'

export function rssFeedResponse({
  canonical_rss_feed_id: _,
  ...feed
}: ViewRssFeed & { canonical_rss_feed_id?: string | null }) {
  return proxyRssFeedCoverArt(feed)
}

/** The cache also carries media lookup columns. Readers use data and the resolved embed. */
export function rssItemResponse(
  item: ViewRssFeedItem & { lingua_rs_detected_language?: string | null },
) {
  return {
    __entity_type: item.__entity_type,
    id: item.id,
    guid: item.guid,
    published_at: item.published_at,
    media_type: item.media_type,
    lingua_rs_detected_language: item.lingua_rs_detected_language,
    data: item.data,
    url: item.url,
    categories: item.categories,
    rss_feed: rssFeedResponse(item.rss_feed),
    rss_feed_sources: item.rss_feed_sources?.map(rssFeedResponse),
  }
}
