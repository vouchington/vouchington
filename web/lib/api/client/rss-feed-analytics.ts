import { queueEvent } from './events'

export function trackRssFeedView(rssFeedId: string): void {
  queueEvent({ type: 'page_view', page_kind: 'rss_feed', page_id: rssFeedId })
}

export function trackRssFeedItemView(rssFeedItemId: string): void {
  queueEvent({ type: 'page_view', page_kind: 'rss_feed_item', page_id: rssFeedItemId })
}
