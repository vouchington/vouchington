const PUBLIC_USER_SHAPE_CACHE_VERSION = 'v2'
const TOPIC_PLACEMENT_SHAPE_CACHE_VERSION = 'v3'
const POST_SHAPE_CACHE_VERSION = 'v4'

// Data only. Admin processes must see even the caches owned by unloaded services.
export const cacheDefinitions = {
  users_private: { adminGroup: 'users', prefix: 'users_private' },
  users_public: {
    adminGroup: 'users',
    prefix: 'users_public',
    suffix: PUBLIC_USER_SHAPE_CACHE_VERSION,
  },
  user_metrics: { adminGroup: 'users', prefix: 'user_metrics', suffix: 'v3' },
  user_metrics_owner: { adminGroup: 'users', prefix: 'user_metrics_owner', suffix: 'v2' },
  markdown_admin: { adminGroup: 'users', prefix: 'markdown_admin' },
  profile_links: { adminGroup: 'users', prefix: 'profile_links' },
  public_bluesky_accounts: { adminGroup: 'users', prefix: 'public_bluesky_accounts' },
  prioritized_referral_links: { adminGroup: 'users', prefix: 'prioritized_referral_links' },
  landing_page_analytics: { adminGroup: 'users', prefix: 'landing_page_analytics', suffix: 'v1' },
  topics: { adminGroup: 'topics', prefix: 'topics', suffix: TOPIC_PLACEMENT_SHAPE_CACHE_VERSION },
  topics_with_redirect: {
    adminGroup: 'topics',
    prefix: 'topics_with_redirect',
    suffix: TOPIC_PLACEMENT_SHAPE_CACHE_VERSION,
  },
  topic_metrics: { adminGroup: 'topics', prefix: 'topic_metrics' },
  topic_elections: { adminGroup: 'topics', prefix: 'topic_elections' },
  topic_hierarchy: { adminGroup: 'topics', prefix: 'topic_hierarchy' },
  topic_content_updates: { adminGroup: 'topics', prefix: 'topic_content_updates' },
  topic_attributes: { adminGroup: 'topics', prefix: 'topic_attributes' },
  fediverse_instances: { adminGroup: 'topics', prefix: 'fediverse_instances' },
  curated_aside_items: { adminGroup: 'topics', prefix: 'curated_aside_items' },
  countries: { adminGroup: 'topics', prefix: 'countries' },
  currencies: { adminGroup: 'topics', prefix: 'currencies' },
  copyright_jurisdiction_availability: {
    adminGroup: 'topics',
    prefix: 'copyright_jurisdiction_availability',
  },
  referral_link_validations: { adminGroup: 'topics', prefix: 'referral_link_validations' },
  referral_link_validation_list: { adminGroup: 'topics', prefix: 'referral_link_validation_list' },
  fediverse_search: { adminGroup: 'topics', prefix: 'fediverse-search' },
  search_embeddings: {
    adminClearExclusion:
      'Clearing stable query vectors adds PostgreSQL lookups and can trigger paid Vertex calls on misses without improving freshness.',
    prefix: 'gemini_embedding_2_embeddings_search_embeddings',
  },
  posts: { adminGroup: 'posts', prefix: 'posts', suffix: POST_SHAPE_CACHE_VERSION },
  anonymous_post_snapshots: {
    adminGroup: 'posts',
    prefix: 'anonymous_post_snapshots',
    suffix: 'v3',
  },
  post_metrics: { adminGroup: 'posts', prefix: 'post_metrics', suffix: 'v2' },
  post_elections: { adminGroup: 'posts', prefix: 'post_elections' },
  experience_series_membership: { adminGroup: 'posts', prefix: 'experience_series_membership' },
  post_hacker_news_urls: { adminGroup: 'posts', prefix: 'post_hacker_news_urls' },
  communities: { adminGroup: 'communities', prefix: 'communities', suffix: 'v1' },
  community_list_item_counts: { adminGroup: 'communities', prefix: 'community_list_item_counts' },
  community_metrics: { adminGroup: 'communities', prefix: 'community_metrics' },
  community_memberships_by_user: {
    adminGroup: 'communities',
    prefix: 'community-memberships-by-user',
  },
  community_moderators: { adminGroup: 'communities', prefix: 'community-moderators' },
  rss_feeds: { adminGroup: 'rss', prefix: 'rss_feeds' },
  canonical_rss_feeds: { adminGroup: 'rss', prefix: 'canonical_rss_feeds' },
  rss_feed_items: { adminGroup: 'rss', prefix: 'rss_feed_items' },
  rss_feed_item_elections: { adminGroup: 'rss', prefix: 'rss_feed_item_elections' },
  podcast_chapters: { adminGroup: 'rss', prefix: 'podcast_chapters' },
  urls: { adminGroup: 'urls', prefix: 'urls' },
  canonical_urls: { adminGroup: 'urls', prefix: 'canonical_urls' },
  hacker_news_roots: { adminGroup: 'urls', prefix: 'hacker_news_roots' },
  hacker_news_state: { adminGroup: 'urls', prefix: 'hacker_news_state' },
  hacker_news_items: { adminGroup: 'urls', prefix: 'hacker_news_items' },
  url_hostnames: { adminGroup: 'urls', prefix: 'url_hostnames' },
  hostname_elections: { adminGroup: 'urls', prefix: 'hostname_elections' },
  email_domain_validation: { adminGroup: 'urls', prefix: 'email-domain-validation' },
  provenance_clients: { adminGroup: 'provenance', prefix: 'provenance_clients' },
  post_provenance: { adminGroup: 'provenance', prefix: 'post_provenance' },
  topic_provenance: { adminGroup: 'provenance', prefix: 'topic_provenance' },
  community_provenance: { adminGroup: 'provenance', prefix: 'community_provenance' },
  rss_feed_provenance: { adminGroup: 'provenance', prefix: 'rss_feed_provenance' },
  list_provenance: { adminGroup: 'provenance', prefix: 'list_provenance' },
  entity_relation_elections: { adminGroup: 'elections', prefix: 'entity_relation_elections' },
  agent_moderation_elections: { adminGroup: 'elections', prefix: 'agent_moderation_elections' },
} as const

type Definition = (typeof cacheDefinitions)[keyof typeof cacheDefinitions]

export type CachePolicy =
  | (Definition & { suffix?: string })
  | { prefix: string; adminClearExclusion: string }
