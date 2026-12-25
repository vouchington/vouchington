/**
 * Every query parameter each RSS feed handler reads. The Worker drops any other from the cache key
 * and from the origin request, and the backend handlers read their parameters from this list.
 */
export const RSS_FEED_PARAMS = {
  '/rss/news': ['apikey', 'category_topic', 'sources', 'topics'],
  '/rss/posts': ['after', 'apikey', 'post_type', 'topics', 'user'],
} as const
