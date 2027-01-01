import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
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
import { CommunityCache } from './community-cache.mts'
import { SEARCH_CACHE_TTL_SECONDS } from './search-cache-ttl.mts'
import { topicPageCaches } from './topic-page-caches.mts'
import { referenceCaches } from './reference-caches.mts'
import { postSidecarCaches } from './post-sidecar-caches.mts'
import { detailReadCaches } from './detail-read-caches.mts'
import { profileCaches } from './profile-caches.mts'

const CANONICAL_REFERENCE_NULL_TTL_SECONDS = 5
const hashCaseSensitiveKey = (key: string) => createHash('sha256').update(key.trim()).digest('hex')

export const caches = {
  markdown_admin: new ValkeyCache({
    ...cacheDefinitions.markdown_admin,
    ttlSeconds: CACHE_TTLS_SECONDS.markdown_admin,
  }),
  provenance_clients: new ValkeyCache({
    ...cacheDefinitions.provenance_clients,
    ttlSeconds: CACHE_TTLS_SECONDS.provenance_clients,
    staleRefresh: false,
  }),
  post_provenance: new ValkeyCache({
    ...cacheDefinitions.post_provenance,
    ttlSeconds: CACHE_TTLS_SECONDS.post_provenance,
    staleRefresh: false,
  }),
  topic_provenance: new ValkeyCache({
    ...cacheDefinitions.topic_provenance,
    ttlSeconds: CACHE_TTLS_SECONDS.topic_provenance,
    staleRefresh: false,
  }),
  community_provenance: new ValkeyCache({
    ...cacheDefinitions.community_provenance,
    ttlSeconds: CACHE_TTLS_SECONDS.community_provenance,
    staleRefresh: false,
  }),
  rss_feed_provenance: new ValkeyCache({
    ...cacheDefinitions.rss_feed_provenance,
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feed_provenance,
    staleRefresh: false,
  }),
  hacker_news_roots: new ValkeyCache<{ id: string; generation: string }>({
    ...cacheDefinitions.hacker_news_roots,
    ttlSeconds: CACHE_TTLS_SECONDS.hacker_news_roots,
    staleRefresh: false,
    keySerializer: key => `${key.generation}:${key.id}`,
  }),
  hacker_news_state: new ValkeyCache({
    ...cacheDefinitions.hacker_news_state,
    ttlSeconds: CACHE_TTLS_SECONDS.hacker_news_state,
    staleRefresh: false,
  }),
  hacker_news_items: new ValkeyCache({
    ...cacheDefinitions.hacker_news_items,
    ttlSeconds: CACHE_TTLS_SECONDS.hacker_news_items,
    staleRefresh: false,
  }),
  users_private: new EntityBloomCache('users', {
    ...cacheDefinitions.users_private,
    client: primaryCacheValkeyClient,
    ttlSeconds: CACHE_TTLS_SECONDS.users_private,
  }),
  users_public: new EntityBloomCache('users', {
    ...cacheDefinitions.users_public,
    ttlSeconds: CACHE_TTLS_SECONDS.users_public,
  }),
  user_metrics: new ValkeyCache({
    ...cacheDefinitions.user_metrics,
    ttlSeconds: CACHE_TTLS_SECONDS.user_metrics,
  }),
  // The owner's own view of their profile metrics, keyed by user id only. Only the owner's own
  // read fills it (see @services/entity-fetch/metrics-owner-cache).
  user_metrics_owner: new ValkeyCache({
    ...cacheDefinitions.user_metrics_owner,
    ttlSeconds: CACHE_TTLS_SECONDS.user_metrics_owner,
  }),
  topics: new EntityBloomCache('topics', {
    ...cacheDefinitions.topics,
    ttlSeconds: CACHE_TTLS_SECONDS.topics,
  }),
  topics_with_redirect: new EntityBloomCache('topics', {
    ...cacheDefinitions.topics_with_redirect,
    ttlSeconds: CACHE_TTLS_SECONDS.topics_with_redirect,
  }),
  ...topicPageCaches,
  ...referenceCaches,
  ...postSidecarCaches,
  ...detailReadCaches,
  ...profileCaches,
  agent_moderation_elections: new ValkeyCache({
    ...cacheDefinitions.agent_moderation_elections,
    ttlSeconds: CACHE_TTLS_SECONDS.agent_moderation_elections,
  }),
  entity_relation_elections: new ValkeyCache<EntityRelationElectionCacheKey>({
    ...cacheDefinitions.entity_relation_elections,
    ttlSeconds: CACHE_TTLS_SECONDS.entity_relation_elections,
    keySerializer: serializeEntityRelationElectionCacheKey,
  }),
  posts: new EntityBloomCache('posts', {
    ...cacheDefinitions.posts,
    ttlSeconds: CACHE_TTLS_SECONDS.posts,
  }),
  anonymous_post_snapshots: new ValkeyCache<string>({
    ...cacheDefinitions.anonymous_post_snapshots,
    ttlSeconds: SEARCH_CACHE_TTL_SECONDS,
  }),
  communities: new CommunityCache('communities', {
    ...cacheDefinitions.communities,
    ttlSeconds: CACHE_TTLS_SECONDS.communities,
  }),
  // The community page's metrics by community id (see @services/communities/metrics-cached).
  community_metrics: new ValkeyCache({
    ...cacheDefinitions.community_metrics,
    ttlSeconds: CACHE_TTLS_SECONDS.community_metrics,
    staleRefresh: false,
  }),
  community_list_item_counts: new ValkeyCache({
    ...cacheDefinitions.community_list_item_counts,
    ttlSeconds: CACHE_TTLS_SECONDS.community_list_item_counts,
    staleRefresh: false,
  }),
  experience_series_membership: new ValkeyCache({
    ...cacheDefinitions.experience_series_membership,
    ttlSeconds: CACHE_TTLS_SECONDS.experience_series_membership,
  }),
  post_metrics: new ValkeyCache({
    ...cacheDefinitions.post_metrics,
    ttlSeconds: CACHE_TTLS_SECONDS.post_metrics,
  }),
  post_elections: new ValkeyCache({
    ...cacheDefinitions.post_elections,
    ttlSeconds: CACHE_TTLS_SECONDS.post_elections,
  }),
  rss_feeds: new ValkeyCache({
    ...cacheDefinitions.rss_feeds,
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feeds,
  }),
  rss_feed_items: new EntityBloomCache('rss_feed_items', {
    ...cacheDefinitions.rss_feed_items,
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feed_items,
  }),
  rss_feed_item_elections: new ValkeyCache({
    ...cacheDefinitions.rss_feed_item_elections,
    ttlSeconds: CACHE_TTLS_SECONDS.rss_feed_item_elections,
  }),
  urls: new ValkeyCache({
    ...cacheDefinitions.urls,
    ttlSeconds: CACHE_TTLS_SECONDS.urls,
    // Keyed by URL id only. The serializer hashes that id; ids need no case-sensitive handling.
    keySerializer: (key: string) => createHash('sha256').update(key.trim()).digest('hex'),
  }),
  // Resolve a URL or feed URL reference to the stored URL's or canonical feed's id. A reference is
  // a URL, whose path is case-sensitive, so keys are hashed. Short TTLs bound how long a new URL or
  // feed stays unfound or a deleted feed stays found, since the reference text has no entity key to
  // invalidate. Visibility is checked after the read, against the url_hostnames cache.
  canonical_urls: new ValkeyCache({
    ...cacheDefinitions.canonical_urls,
    ttlSeconds: CACHE_TTLS_SECONDS.canonical_urls,
    nullTtlSeconds: CANONICAL_REFERENCE_NULL_TTL_SECONDS,
    keySerializer: hashCaseSensitiveKey,
  }),
  canonical_rss_feeds: new ValkeyCache({
    ...cacheDefinitions.canonical_rss_feeds,
    ttlSeconds: CACHE_TTLS_SECONDS.canonical_rss_feeds,
    nullTtlSeconds: CANONICAL_REFERENCE_NULL_TTL_SECONDS,
    keySerializer: hashCaseSensitiveKey,
  }),
  url_hostnames: new ValkeyCache({
    // Config-driven source-type changes can replay before runtime invalidation is available.
    // A new source classification must not reuse the prior hostname policy cache namespace.
    ...cacheDefinitions.url_hostnames,
    suffix: getDomainBlacklistSourceTypeVersion(),
    ttlSeconds: CACHE_TTLS_SECONDS.url_hostnames,
  }),
  email_domain_validation: new ValkeyCache({
    ...cacheDefinitions.email_domain_validation,
    suffix: getDomainBlacklistSourceTypeVersion(),
    ttlSeconds: CACHE_TTLS_SECONDS.email_domain_validation,
  }),
  hostname_elections: new ValkeyCache({
    ...cacheDefinitions.hostname_elections,
    ttlSeconds: CACHE_TTLS_SECONDS.hostname_elections,
  }),
}
