import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'

/** Staff-curated and reference lists shared by every viewer. Registered in `caches`. */
export const referenceCaches = {
  // Each aside type's curated rows, without entity data (see @services/curated-aside-items/list).
  curated_aside_items: new ValkeyCache({
    prefix: 'curated_aside_items',
    ttlSeconds: CACHE_TTLS_SECONDS.curated_aside_items,
    staleRefresh: false,
  }),
  // Only migrations write countries, so the TTL is its only refresh.
  countries: new ValkeyCache({
    prefix: 'countries',
    ttlSeconds: CACHE_TTLS_SECONDS.countries,
    staleRefresh: false,
  }),
}
