export interface UserPrivateMetricsCount {
  posts_saved: number
  posts_hidden: number
  posts_following: number
  posts_subscribed: number
  topics_blocked: number
  topics_muted: number
  topics_viewed: number
  topics_subscribed_posts: number
  topics_subscribed_news: number
  topics_dismissed_recommendations: number
  users_blocked: number
  users_muted: number
  users_subscribed_posts: number
  users_dismissed_recommendations: number
  rss_feeds_subscribed: number
  rss_feeds_muted: number
  rss_feeds_viewed: number
  rss_feed_items_saved: number
  rss_feed_items_hidden: number
  rss_feed_items_viewed: number
  urls_saved: number
  domains_blocked: number
  domains_muted: number
  communities_saved: number
  communities_proxy_following: number
  communities_proxy_muted: number
}

export type UserPrivateMetricsCapped = { [Key in keyof UserPrivateMetricsCount]: boolean }

export interface UserMetrics {
  __entity_type: 'user_metrics'
  id: string
  counts_are_minimum: boolean
  count: {
    reviews: number
    discussions: number
    comments: number
    users_following: number
    users_followers: number
    topics_following: number
    rss_feeds_following: number
    communities_member: number
  }
  /**
   * `true` means the real total is larger than the cap and `count` holds the cap. Show it as "1k+".
   */
  count_capped: {
    reviews: boolean
    discussions: boolean
    comments: boolean
    users_following: boolean
    users_followers: boolean
    topics_following: boolean
    rss_feeds_following: boolean
    communities_member: boolean
  }
  /** Whether this viewer may open each list. The matching profile page is "not found" when false. */
  lists_visible: Record<
    | Exclude<keyof UserMetrics['count'], 'reviews' | 'discussions' | 'comments'>
    | 'shares'
    | 'vouched_links',
    boolean
  >
  private_count?: UserPrivateMetricsCount
  /** Same keys as `private_count`; `true` means the real total is larger than the cap. */
  private_count_capped?: UserPrivateMetricsCapped
}
