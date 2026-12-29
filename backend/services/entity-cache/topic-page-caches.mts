import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'

/** The topic page's shared entries, keyed by topic id. Registered in `caches`. */
export const topicPageCaches = {
  topic_metrics: new ValkeyCache({
    ...cacheDefinitions.topic_metrics,
    ttlSeconds: CACHE_TTLS_SECONDS.topic_metrics,
  }),
  topic_elections: new ValkeyCache({
    ...cacheDefinitions.topic_elections,
    ttlSeconds: CACHE_TTLS_SECONDS.topic_elections,
  }),
  // Parent and child ids and counts (see @services/topics/hierarchy-cached).
  topic_hierarchy: new ValkeyCache({
    ...cacheDefinitions.topic_hierarchy,
    ttlSeconds: CACHE_TTLS_SECONDS.topic_hierarchy,
    staleRefresh: false,
  }),
  // Who last edited the content and when (see @services/topic-revisions/content-update).
  topic_content_updates: new ValkeyCache({
    ...cacheDefinitions.topic_content_updates,
    ttlSeconds: CACHE_TTLS_SECONDS.topic_content_updates,
    staleRefresh: false,
  }),
  // A topic's card, retailer, rewards, status and spending rows, and a referral program's
  // validation info (see @services/topics/attributes-cached).
  topic_attributes: new ValkeyCache({
    ...cacheDefinitions.topic_attributes,
    ttlSeconds: CACHE_TTLS_SECONDS.topic_attributes,
    staleRefresh: false,
  }),
}
