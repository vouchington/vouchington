import type { FlushTargetPrefixRegistry, ServiceFlushConcern } from './concerns.mts'

export const CACHE_GROUPS = [
  {
    name: 'users',
    prefixes: [
      'users_private',
      'users_public',
      'user_metrics',
      'user_metrics_owner',
      'markdown_admin',
      'profile_links',
      'user_lists',
    ],
  },
  {
    name: 'topics',
    prefixes: [
      'topics',
      'topics_with_redirect',
      'topic_metrics',
      'topic_elections',
      'topic_hierarchy',
      'topic_content_updates',
      'topic_attributes',
      'fediverse_instances',
      'curated_aside_items',
      'countries',
      'currencies',
      'copyright_jurisdiction_availability',
      'referral_link_validations',
      'referral_link_validation_list',
    ],
  },
  {
    name: 'posts',
    prefixes: [
      'posts',
      'anonymous_post_snapshots',
      'post_metrics',
      'post_elections',
      'experience_series_membership',
      'post_hacker_news_urls',
    ],
  },
  {
    name: 'communities',
    prefixes: ['communities', 'community_list_item_counts', 'community_metrics'],
  },
  {
    name: 'rss',
    prefixes: ['rss_feeds', 'canonical_rss_feeds', 'rss_feed_items', 'rss_feed_item_elections'],
  },
  {
    name: 'urls',
    prefixes: [
      'urls',
      'canonical_urls',
      'hacker_news_roots',
      'hacker_news_state',
      'hacker_news_items',
      'url_hostnames',
      'hostname_elections',
      'email-domain-validation',
    ],
  },
  {
    name: 'provenance',
    prefixes: [
      'provenance_clients',
      'post_provenance',
      'topic_provenance',
      'community_provenance',
      'rss_feed_provenance',
      'list_provenance',
    ],
  },
  {
    name: 'elections',
    prefixes: ['entity_relation_elections', 'agent_moderation_elections'],
  },
] as const

export const CACHE_FLUSH_PREFIXES = CACHE_GROUPS.flatMap(group => [...group.prefixes])

export const SERVICE_FLUSH_TARGET_PREFIXES = {
  caches: CACHE_FLUSH_PREFIXES.map(prefix => `cache:${prefix}:`),
  'recently-viewed': ['recently-viewed:'],
  blooms: ['bloom-filter:', 'bookmark-bloom-ready:'],
  'rate-limiter': ['rate-limiter:'],
  'dynamic-config': ['dynamic-config:'],
  sessions: [
    'voucha:jwt-stale:',
    'voucha:jwt-revoked:',
    'passkey-challenge:',
    'mfa-login-attempt:',
    'mfa-reauth:',
    'bluesky-oauth-state:',
    'app-attest-challenge:',
    'app-attest-req-nonce:',
  ],
} satisfies Record<ServiceFlushConcern, readonly string[]>

export function createFlushTargetPrefixRegistry(
  queuePrefixes: readonly string[],
): FlushTargetPrefixRegistry {
  return { ...SERVICE_FLUSH_TARGET_PREFIXES, queues: [...queuePrefixes] }
}
