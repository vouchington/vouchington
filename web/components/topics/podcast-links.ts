import type { ViewRssFeed } from '@/types/rss-feeds'

export function podcastAddress(
  feed: Pick<ViewRssFeed, 'feed_type' | 'is_enabled' | 'is_discoverable' | 'rss_feed_url'>,
) {
  if (feed.feed_type !== 'podcast' || !feed.is_enabled || !feed.is_discoverable) return null
  const address = feed.rss_feed_url.url
  const url = URL.parse(address)
  if (!url || url.username || url.password || !['http:', 'https:'].includes(url.protocol))
    return null
  return address
}

export function podcastApps(address: string, ios: boolean) {
  if (!ios) return []
  const url = new URL(address)
  return [
    { name: 'Overcast', href: `overcast://x-callback-url/add?url=${encodeURIComponent(address)}` },
    { name: 'Pocket Casts', href: `pktc://subscribe/${url.href.slice(url.protocol.length + 2)}` },
  ]
}
