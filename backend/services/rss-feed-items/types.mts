import type { EmbeddedViewUrl } from '@services/urls/types'
import type { RssFeedRow, ViewRssFeed } from '@voucha/types/entities/rss-feed'
import type { Topic } from '@services/topics/types'
import type { RssFeedItemsResult } from '@voucha/types/entities/rss-feed-item-search'

export type ViewRssFeedItem = {
  __entity_type: 'rss_feed_item'
  id: string // UUIDv7 routing-safe identifier
  guid: string
  published_at: Date
  media_type?: 'article' | 'audio' | 'video'
  data: RssFeedItemToUpsert
  url: EmbeddedViewUrl
  rss_feed: ViewRssFeed
  rss_feed_sources?: ViewRssFeed[]
  categories: Array<{
    id: string | null
    category_text: string
    topic: Omit<
      Topic,
      'logo_image_id' | 'hero_image_id' | 'logo_image_placement' | 'hero_image_placement'
    > | null
    hashtag?: {
      id: string
      key: string
      display_token: string
      topic_id: string | null
    } | null
    votes_score_net: number | null
  }>
}

/** An item as `view_rss_feed_items` returns it. */
export type RssFeedItemRow = Omit<ViewRssFeedItem, 'rss_feed' | 'rss_feed_sources'> & {
  rss_feed: RssFeedRow
  rss_feed_sources?: RssFeedRow[]
}

export type { RssFeedItemsResult }

/** The stored item, normalized from feedsmith parseFeed() (RSS, Atom, JSON Feed). */
export type RssFeedItemToUpsert = {
  link: string
  guid: string
  pubDate?: string
  isoDate?: string
  title?: string
  /** The article body. Text that only looks like Markdown is escaped. */
  markdown?: string
  /** A short plain-text summary for cards and previews. */
  description?: string
  'media:starRating'?: {
    average?: number
    count?: number
    min?: number
    max?: number
  }
  'media:statistics'?: {
    views?: number
  }
  categories?: string[]
  // Media fields
  media_type?: 'article' | 'audio' | 'video'
  enclosure_url?: string
  enclosure_type?: string
  enclosure_length?: number
  duration_seconds?: number
  thumbnail_url?: string
  chapters_url?: string
  chapters_type?: string
  video_id?: string
  video_platform?: string
  player_url?: string
  [key: string]: unknown
}

/** An item as the crawler read it. Saving a new or changed item converts `body_html` to `markdown`. */
export type CrawledRssFeedItem = RssFeedItemToUpsert & { body_html?: string }
