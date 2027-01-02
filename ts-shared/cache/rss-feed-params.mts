/**
 * Every query parameter each RSS feed handler reads. The Worker drops any other from the cache key
 * and from the origin request, and the backend handlers read their parameters from this list.
 */
export const RSS_FEED_PARAMS = {
  '/rss/news': ['apikey', 'category_topic', 'sources', 'topics'],
  '/rss/posts': ['after', 'apikey', 'post_type', 'topics', 'user'],
} as const

/**
 * How long the edge serves a public feed before it fetches it again. A WebSub ping waits this long,
 * so that the hub does not fetch the copy from before the change.
 */
export const RSS_EDGE_CACHE_TTL_SECONDS = 300

// A cache fill can drop or reorder parameters. Never grant that request the published URL allowance.
export const RSS_NORMALIZED_HEADER = 'x-voucha-rss-normalized'
