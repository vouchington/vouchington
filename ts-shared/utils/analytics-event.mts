export const ANALYTICS_BATCH_LIMIT = 100

export type AnalyticsEvent =
  | {
      type: 'page_view'
      page_kind: 'rss_feed' | 'rss_feed_item' | 'topic' | 'post' | 'user'
      page_id: string
    }
  | {
      type: 'page_view'
      page_kind: 'landing_page'
      page_id: string
      referrer?: string
      utm_source?: string
      utm_medium?: string
      utm_campaign?: string
      utm_content?: string
    }
  | ({ type: 'click' } & ClickFields)
  | InteractionEvent
  | ({ type: 'impression' } & ImpressionFields)

export interface ImpressionFields {
  list_kind:
    | 'news'
    | 'feed_news'
    | 'topic_news'
    | 'community_news'
    | 'posts'
    | 'feed_posts'
    | 'community_posts'
    | 'topic_posts'
    | 'profile_posts'
    | 'topics'
    | 'sources'
    | 'communities'
  list_id?: string
  item_kind: 'rss_feed_item' | 'post' | 'topic' | 'rss_feed' | 'community'
  item_id: string
  position: number
}

export const INTERACTION_TEXT_LIMIT = 500

export type SearchKind =
  | 'news'
  | 'videos'
  | 'podcast-episodes'
  | 'posts'
  | 'topics'
  | 'sources'
  | 'communities'
  | 'topic-recommendations'
  | 'users'
  | 'urls'
  | 'topic-aliases'
  | 'web-search'
  | 'domains'
  | 'fediverse'
  | 'top-hashtags'

export type FilterKind =
  | SearchKind
  | 'rss-feed-categories'
  | 'command'
  | 'referral-links'
  | 'bookmarks'

export type InteractionEvent =
  | {
      type: 'open'
      method?: 'click' | 'button' | 'key'
      target_kind: 'rss_feed_item'
      target_id: string
    }
  | {
      type: 'close'
      method: 'click' | 'button' | 'key'
      target_kind: 'rss_feed_item'
      target_id: string
    }
  | { type: 'play'; target_kind: 'rss_feed_item' | 'post'; target_id: string }
  | { type: 'search'; search_kind: SearchKind; search_text: string }
  | {
      type: 'filter'
      search_kind: FilterKind
      filter_name:
        | 'sort'
        | 'hacker_news'
        | 'time_range'
        | 'publisher_type'
        | 'status'
        | 'mapping'
        | 'blocked'
        | 'crawlable'
        | 'provider'
        | 'tab'
        | 'feed_type'
        | 'media_type'
      filter_value: string
    }

export type ClickFields =
  | {
      page_kind: 'landing_page'
      page_id: string
      target_kind: 'item'
      target_id: string
      group_member_id?: string
    }
  | {
      page_kind: 'rss_feed_item'
      page_id: string
      target_kind: 'article_url'
    }
  | {
      page_kind: 'post'
      page_id: string
      target_kind: 'rss_feed_item'
      target_id: string
    }
  | {
      page_kind: 'rss_feed_item' | 'post'
      page_id: string
      target_kind: 'hacker_news'
      target_id: string
    }
