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
  | {
      type: 'click'
      page_kind: 'landing_page'
      page_id: string
      target_kind: 'item'
      target_id: string
      group_member_id?: string
    }
  | {
      type: 'click'
      page_kind: 'rss_feed_item'
      page_id: string
      target_kind: 'article_url'
      target_id: string
    }
  | {
      type: 'click'
      page_kind: 'post'
      page_id: string
      target_kind: 'rss_feed_item'
      target_id: string
    }
  | {
      type: 'click'
      page_kind: 'rss_feed_item' | 'post'
      page_id: string
      target_kind: 'hacker_news'
      target_id: string
    }
