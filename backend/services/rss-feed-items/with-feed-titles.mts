import { withFeedTitle } from '@ts-shared/utils/source-topic-name'
import type { RssFeedItemRow, ViewRssFeedItem } from './types.mts'

export function withFeedTitles(row: RssFeedItemRow): ViewRssFeedItem {
  return {
    ...row,
    rss_feed: withFeedTitle(row.rss_feed),
    rss_feed_sources: row.rss_feed_sources?.map(withFeedTitle),
  }
}
