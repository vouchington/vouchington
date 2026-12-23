import { primaryCacheValkeyClient } from '@data-stores/valkey/clients'
import { createHash } from 'node:crypto'
import { getDomainBlacklistSourceTypeVersion } from '@voucha/types/entities/domain-blacklist-source'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'
import {
  serializeEntityRelationElectionCacheKey,
  type EntityRelationElectionCacheKey,
} from './entity-relation-election-key.mts'
import { EntityBloomCache } from './entity-bloom-cache.mts'
import { SEARCH_CACHE_TTL_SECONDS } from './search-cache-ttl.mts'

const CANONICAL_REFERENCE_NULL_TTL_SECONDS = 5
const hashCaseSensitiveKey = (key: string) => createHash('sha256').update(key.trim()).digest('hex')

const PUBLIC_USER_SHAPE_CACHE_VERSION = 'v2'
const TOPIC_PLACEMENT_SHAPE_CACHE_VERSION = 'v3'
const POST_SHAPE_CACHE_VERSION = 'v3'

export const caches = {
  markdown_admin: new ValkeyCache({
    prefix: 'markdown_admin',
    ttlSeconds: CACHE_TTLS_SECONDS.markdown_admin,
  }),
  provenance_clients: new ValkeyCache({
    prefix: 'provenance_clients',
    ttlSeconds: CACHE_TTLS_SECONDS.provenance_clients,
    staleRefresh: false,
  }),
  post_provenance: new ValkeyCache({
    prefix: 'post_provenance',
    ttlSeconds: CACHE_TTLS_SECONDS.post_provenance,
    staleRefresh: false,
  }),
  topic_provenance: new ValkeyCache({
    prefix: 'topic_provenance',
    ttlSeconds: CACHE_TTLS_SECONDS.topic_provenance,
    staleRefresh: false,
  }),
  community_provenance: new ValkeyCache({
    prefix: 'community_provenance',
    ttlSeconds: CACHE_TTLS_SECONDS.community_provenance,
    staleRefresh: false,
  }),
  rss_feed_provenance: new ValkeyCache({
    prefix: 'rss_feed_provenance',
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feed_provenance,
    staleRefresh: false,
  }),
  hacker_news_roots: new ValkeyCache<{ id: string; generation: string }>({
    prefix: 'hacker_news_roots',
    ttlSeconds: CACHE_TTLS_SECONDS.hacker_news_roots,
    staleRefresh: false,
    keySerializer: key => `${key.generation}:${key.id}`,
  }),
  hacker_news_state: new ValkeyCache({
    prefix: 'hacker_news_state',
    ttlSeconds: CACHE_TTLS_SECONDS.hacker_news_state,
    staleRefresh: false,
  }),
  hacker_news_items: new ValkeyCache({
    prefix: 'hacker_news_items',
    ttlSeconds: CACHE_TTLS_SECONDS.hacker_news_items,
    staleRefresh: false,
  }),
  users_private: new EntityBloomCache('users', {
    prefix: 'users_private',
    client: primaryCacheValkeyClient,
    ttlSeconds: CACHE_TTLS_SECONDS.users_private,
  }),
  users_public: new EntityBloomCache('users', {
    prefix: `users_public:${PUBLIC_USER_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.users_public,
  }),
  user_metrics: new ValkeyCache({
    prefix: 'user_metrics:v3',
    ttlSeconds: CACHE_TTLS_SECONDS.user_metrics,
  }),
  // The owner's own view of their profile metrics, keyed by user id only. Only the owner's own
  // read fills it (see @services/entity-fetch/metrics-owner-cache).
  user_metrics_owner: new ValkeyCache({
    prefix: 'user_metrics_owner:v2',
    ttlSeconds: CACHE_TTLS_SECONDS.user_metrics_owner,
  }),
  // A user's profile links by user id, without image placements (see @services/my/profile-links-cached).
  profile_links: new ValkeyCache({
    prefix: 'profile_links',
    ttlSeconds: CACHE_TTLS_SECONDS.profile_links,
    staleRefresh: false,
  }),
  topics: new EntityBloomCache('topics', {
    prefix: `topics:${TOPIC_PLACEMENT_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.topics,
  }),
  topics_with_redirect: new EntityBloomCache('topics', {
    prefix: `topics_with_redirect:${TOPIC_PLACEMENT_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.topics_with_redirect,
  }),
  topic_metrics: new ValkeyCache({
    prefix: 'topic_metrics',
    ttlSeconds: CACHE_TTLS_SECONDS.topic_metrics,
  }),
  topic_elections: new ValkeyCache({
    prefix: 'topic_elections',
    ttlSeconds: CACHE_TTLS_SECONDS.topic_elections,
  }),
  agent_moderation_elections: new ValkeyCache({
    prefix: 'agent_moderation_elections',
    ttlSeconds: CACHE_TTLS_SECONDS.agent_moderation_elections,
  }),
  entity_relation_elections: new ValkeyCache<EntityRelationElectionCacheKey>({
    prefix: 'entity_relation_elections',
    ttlSeconds: CACHE_TTLS_SECONDS.entity_relation_elections,
    keySerializer: serializeEntityRelationElectionCacheKey,
  }),
  posts: new EntityBloomCache('posts', {
    prefix: `posts:${POST_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.posts,
  }),
  anonymous_post_snapshots: new ValkeyCache<string>({
    prefix: 'anonymous_post_snapshots:v2',
    ttlSeconds: SEARCH_CACHE_TTL_SECONDS,
  }),
  communities: new EntityBloomCache('communities', {
    prefix: 'communities:v1',
    ttlSeconds: CACHE_TTLS_SECONDS.communities,
  }),
  // The community page's metrics by community id (see @services/communities/metrics-cached).
  community_metrics: new ValkeyCache({
    prefix: 'community_metrics',
    ttlSeconds: CACHE_TTLS_SECONDS.community_metrics,
    staleRefresh: false,
  }),
  community_list_item_counts: new ValkeyCache({
    prefix: 'community_list_item_counts',
    ttlSeconds: CACHE_TTLS_SECONDS.community_list_item_counts,
    staleRefresh: false,
  }),
  experience_series_membership: new ValkeyCache({
    prefix: 'experience_series_membership',
    ttlSeconds: CACHE_TTLS_SECONDS.experience_series_membership,
  }),
  post_metrics: new ValkeyCache({
    prefix: 'post_metrics',
    ttlSeconds: CACHE_TTLS_SECONDS.post_metrics,
  }),
  post_elections: new ValkeyCache({
    prefix: 'post_elections',
    ttlSeconds: CACHE_TTLS_SECONDS.post_elections,
  }),
  rss_feeds: new ValkeyCache({
    prefix: 'rss_feeds',
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feeds,
  }),
  rss_feed_items: new EntityBloomCache('rss_feed_items', {
    prefix: 'rss_feed_items',
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feed_items,
  }),
  rss_feed_item_elections: new ValkeyCache({
    prefix: 'rss_feed_item_elections',
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feed_item_elections,
  }),
  urls: new ValkeyCache({
    prefix: 'urls',
    ttlSeconds: CACHE_TTLS_SECONDS.urls,
    // URL paths are case-sensitive; SHA-256 hashing prevents collisions from ValkeyCache's
    // default toLowerCase() normalization (e.g. /Path and /path must be distinct cache keys).
    keySerializer: (key: string) => createHash('sha256').update(key.trim()).digest('hex'),
  }),
  // Resolve a URL or feed URL reference to the stored URL's or canonical feed's id. A reference is
  // a URL, whose path is case-sensitive, so keys are hashed. Short TTLs bound how long a new URL or
  // feed stays unfound or a deleted feed stays found, since the reference text has no entity key to
  // invalidate. Visibility is checked after the read, against the url_hostnames cache.
  canonical_urls: new ValkeyCache({
    prefix: 'canonical_urls',
    ttlSeconds: CACHE_TTLS_SECONDS.canonical_urls,
    nullTtlSeconds: CANONICAL_REFERENCE_NULL_TTL_SECONDS,
    keySerializer: hashCaseSensitiveKey,
  }),
  canonical_rss_feeds: new ValkeyCache({
    prefix: 'canonical_rss_feeds',
    ttlSeconds: CACHE_TTLS_SECONDS.canonical_rss_feeds,
    nullTtlSeconds: CANONICAL_REFERENCE_NULL_TTL_SECONDS,
    keySerializer: hashCaseSensitiveKey,
  }),
  url_hostnames: new ValkeyCache({
    // Config-driven source-type changes can replay before runtime invalidation is available.
    // A new source classification must not reuse the prior hostname policy cache namespace.
    prefix: `url_hostnames:${getDomainBlacklistSourceTypeVersion()}`,
    ttlSeconds: CACHE_TTLS_SECONDS.url_hostnames,
  }),
  email_domain_validation: new ValkeyCache({
    prefix: `email-domain-validation:${getDomainBlacklistSourceTypeVersion()}`,
    ttlSeconds: CACHE_TTLS_SECONDS.email_domain_validation,
  }),
  hostname_elections: new ValkeyCache({
    prefix: 'hostname_elections',
    ttlSeconds: CACHE_TTLS_SECONDS.hostname_elections,
  }),
}
