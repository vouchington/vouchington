import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'

/** Single-entity reads shared by every viewer. Registered in `caches`. */
export const detailReadCaches = {
  // A fediverse instance's public NodeInfo columns by topic id (see
  // @services/fediverse-instances/public-attributes).
  fediverse_instances: new ValkeyCache({
    prefix: 'fediverse_instances',
    ttlSeconds: CACHE_TTLS_SECONDS.fediverse_instances,
    staleRefresh: false,
  }),
  // A user list's row by id, private lists included: the reader checks visibility on every
  // request (see @services/lists/cached).
  user_lists: new ValkeyCache({
    prefix: 'user_lists',
    ttlSeconds: CACHE_TTLS_SECONDS.user_lists,
    staleRefresh: false,
  }),
  // A list's creation channel and OAuth client id, which no statement updates.
  list_provenance: new ValkeyCache({
    prefix: 'list_provenance',
    ttlSeconds: CACHE_TTLS_SECONDS.list_provenance,
    staleRefresh: false,
  }),
}
