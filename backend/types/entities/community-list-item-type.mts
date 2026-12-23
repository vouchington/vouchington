export const communityListItemTypeCatalog = Object.freeze({
  topic: {
    apiPathSegment: 'topics',
    webPathSegment: 'topics',
    requestBodyIdField: 'topic_id',
  },
  rss_feed: {
    apiPathSegment: 'rss-feeds',
    webPathSegment: 'feeds',
    requestBodyIdField: 'rss_feed_id',
  },
  post: {
    apiPathSegment: 'posts',
    webPathSegment: 'posts',
    requestBodyIdField: 'post_id',
  },
  url_hostname: {
    apiPathSegment: 'domains',
    webPathSegment: 'domains',
    requestBodyIdField: 'url_hostname_id',
  },
  url: {
    apiPathSegment: 'urls',
    webPathSegment: 'urls',
    requestBodyIdField: 'url_id',
  },
})
