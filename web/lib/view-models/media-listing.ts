import type { RssFeedItemsFeedResponseBody } from '@/types/rss-feed-items'

// Inline pages keep article bodies. Compact cards fetch the body when the modal opens.
export function projectMediaListing(page: RssFeedItemsFeedResponseBody, includeContent = false) {
  const {
    rss_feed_item_content_html,
    posts_metrics: _metrics,
    rss_feed_bookmarks: _sourceBookmarks,
    ...listing
  } = page
  return { ...listing, ...(includeContent && { rss_feed_item_content_html }) }
}

export type MediaListing = ReturnType<typeof projectMediaListing>
