import type { RssFeedResponseBody } from '@/types/api-responses'

export function makeRssFeedResponse(feed: RssFeedResponseBody['rss_feed']): RssFeedResponseBody {
  return { rss_feed: feed }
}
