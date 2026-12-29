import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'

/** Post page entries shared by every viewer, keyed by post id. Registered in `caches`. */
export const postSidecarCaches = {
  // The URL ids a card asks Hacker News about (see @services/urls/hacker-news-post-urls).
  post_hacker_news_urls: new ValkeyCache({
    ...cacheDefinitions.post_hacker_news_urls,
    ttlSeconds: CACHE_TTLS_SECONDS.post_hacker_news_urls,
    staleRefresh: false,
  }),
}
