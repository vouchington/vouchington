import type { NavIntentId } from './types'
import type { MessageKey } from '@ts-shared/ui-messages'
import type { ViewRssFeed } from '@/types/rss-feeds'

export interface FeedTypeNav {
  intent: NavIntentId
  listTitleKey: MessageKey
  listPath: string
}

const SOURCES_NAV: FeedTypeNav = {
  intent: 'web-search',
  listTitleKey: 'nav.sources',
  listPath: '/sources',
}

/**
 * Maps a source RSS feed_type to the breadcrumb/sidebar navigation context.
 * Non-discoverable feeds fall back to /sources (inclusive) since typed list pages
 * (/channels, /podcasts, /news-sources) all filter to discoverable=true.
 */
export function feedTypeNav(
  feedType: ViewRssFeed['feed_type'] | null | undefined,
  isDiscoverable = true,
): FeedTypeNav {
  if (!isDiscoverable) return SOURCES_NAV
  switch (feedType) {
    case 'video':
      return { intent: 'videos', listTitleKey: 'nav.channels', listPath: '/channels' }
    case 'podcast':
      return { intent: 'podcasts', listTitleKey: 'nav.podcasts', listPath: '/podcasts' }
    case 'mixed':
      return SOURCES_NAV
    case 'article':
    case null:
    case undefined:
      break
  }
  return { intent: 'news', listTitleKey: 'nav.newsSources', listPath: '/news-sources' }
}

type SourceFeed = Pick<ViewRssFeed, 'feed_type' | 'is_discoverable'>

/** A source's section: from its own feed, else from a feed below it. */
export function sourceFeedNav(
  ownFeed: SourceFeed | null | undefined,
  descendantFeed: SourceFeed | null | undefined,
): FeedTypeNav {
  const feed = ownFeed ?? descendantFeed
  return feedTypeNav(feed?.feed_type, feed?.is_discoverable)
}
