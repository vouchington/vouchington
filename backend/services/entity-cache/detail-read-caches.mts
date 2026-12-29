import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'

/** Single-entity reads shared by every viewer. Registered in `caches`. */
export const detailReadCaches = {
  // A fediverse instance's public NodeInfo columns by topic id (see
  // @services/fediverse-instances/public-attributes).
  fediverse_instances: new ValkeyCache({
    ...cacheDefinitions.fediverse_instances,
    ttlSeconds: CACHE_TTLS_SECONDS.fediverse_instances,
    staleRefresh: false,
  }),
  // A list's creation channel and OAuth client id, which no statement updates.
  list_provenance: new ValkeyCache({
    ...cacheDefinitions.list_provenance,
    ttlSeconds: CACHE_TTLS_SECONDS.list_provenance,
    staleRefresh: false,
  }),
}
