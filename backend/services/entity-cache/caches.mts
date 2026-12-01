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

const PUBLIC_USER_SHAPE_CACHE_VERSION = 'v2'
const TOPIC_PLACEMENT_SHAPE_CACHE_VERSION = 'v3'

export const caches = {
  users_private: new EntityBloomCache('users', {
    prefix: 'users_private',
    ttlSeconds: CACHE_TTLS_SECONDS.users_private,
  }),
  users_public: new EntityBloomCache('users', {
    prefix: `users_public:${PUBLIC_USER_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.users_public,
  }),
  users_lookup: new ValkeyCache({
    prefix: 'users_lookup',
    ttlSeconds: CACHE_TTLS_SECONDS.users_lookup,
  }),
  user_metrics: new ValkeyCache({
    prefix: 'user_metrics',
    ttlSeconds: CACHE_TTLS_SECONDS.user_metrics,
  }),
  topics: new EntityBloomCache('topics', {
    prefix: `topics:${TOPIC_PLACEMENT_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.topics,
  }),
  topics_with_redirect: new EntityBloomCache('topics', {
    prefix: `topics_with_redirect:${TOPIC_PLACEMENT_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.topics_with_redirect,
  }),
  topics_lookup: new ValkeyCache({
    prefix: 'topics_lookup',
    ttlSeconds: CACHE_TTLS_SECONDS.topics_lookup,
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
    prefix: `posts:${PUBLIC_USER_SHAPE_CACHE_VERSION}`,
    ttlSeconds: CACHE_TTLS_SECONDS.posts,
  }),
  anonymous_post_snapshots: new ValkeyCache<string>({
    prefix: 'anonymous_post_snapshots:v1',
    ttlSeconds: SEARCH_CACHE_TTL_SECONDS,
  }),
  communities: new EntityBloomCache('communities', {
    prefix: 'communities:v1',
    ttlSeconds: CACHE_TTLS_SECONDS.communities,
  }),
  posts_lookup: new ValkeyCache({
    prefix: 'posts_lookup',
    ttlSeconds: CACHE_TTLS_SECONDS.posts_lookup,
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
  urls_lookup: new ValkeyCache({
    prefix: 'urls_lookup',
    ttlSeconds: CACHE_TTLS_SECONDS.urls_lookup,
    // URL paths are case-sensitive. normalizeUrlForCache preserves path case, and SHA-256
    // hashing the key ensures case-distinct paths (e.g. /Path vs /path) don't collide in cache.
    keySerializer: (key: string) => createHash('sha256').update(key.trim()).digest('hex'),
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
