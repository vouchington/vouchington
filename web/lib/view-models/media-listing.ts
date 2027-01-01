import type { RssFeedItemsFeedResponseBody } from '@/types/rss-feed-items'

// Article bodies stay in the page: the modal opens from the list without another request.
export function projectMediaListing(page: RssFeedItemsFeedResponseBody) {
  const { posts_metrics: _metrics, rss_feed_bookmarks: _sourceBookmarks, ...listing } = page
  return listing
}

export type MediaListing = ReturnType<typeof projectMediaListing>
