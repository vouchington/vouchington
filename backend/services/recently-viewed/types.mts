export const recentlyViewedEntityTypes = [
  'topic',
  'post',
  'rss_feed_item',
  'rss_feed',
  'user',
  'landing_page',
] as const

export type RecentlyViewedEntityType = (typeof recentlyViewedEntityTypes)[number]
