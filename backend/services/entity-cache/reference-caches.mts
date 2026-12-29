import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'

/** Staff-curated and reference lists shared by every viewer. Registered in `caches`. */
export const referenceCaches = {
  // Each aside type's curated rows, without entity data (see @services/curated-aside-items/list).
  curated_aside_items: new ValkeyCache({
    ...cacheDefinitions.curated_aside_items,
    ttlSeconds: CACHE_TTLS_SECONDS.curated_aside_items,
    staleRefresh: false,
  }),
  // Only migrations write countries, so the TTL is its only refresh.
  countries: new ValkeyCache({
    ...cacheDefinitions.countries,
    ttlSeconds: CACHE_TTLS_SECONDS.countries,
    staleRefresh: false,
  }),
  // Only migrations write currencies, so the TTL is its only refresh.
  currencies: new ValkeyCache({
    ...cacheDefinitions.currencies,
    ttlSeconds: CACHE_TTLS_SECONDS.currencies,
    staleRefresh: false,
  }),
  // Which territories have an active copyright policy approval.
  copyright_jurisdiction_availability: new ValkeyCache({
    ...cacheDefinitions.copyright_jurisdiction_availability,
    ttlSeconds: CACHE_TTLS_SECONDS.copyright_jurisdiction_availability,
    staleRefresh: false,
  }),
  // A rule set and its first rules by rule set id (see
  // @services/referral-program-link-validations/cached).
  referral_link_validations: new ValkeyCache({
    ...cacheDefinitions.referral_link_validations,
    ttlSeconds: CACHE_TTLS_SECONDS.referral_link_validations,
    staleRefresh: false,
  }),
  // The first page of rule sets by slug, without a search.
  referral_link_validation_list: new ValkeyCache({
    ...cacheDefinitions.referral_link_validation_list,
    ttlSeconds: CACHE_TTLS_SECONDS.referral_link_validation_list,
    staleRefresh: false,
  }),
}
