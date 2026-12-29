import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import { ValkeyCache } from '@data-stores/valkey/cache'
import { CACHE_TTLS_SECONDS } from './config.mts'

/** Profile entries shared by every viewer, keyed by user id. Registered in `caches`. */
export const profileCaches = {
  // A user's profile links, without image placements (see @services/my/profile-links-cached).
  profile_links: new ValkeyCache({
    ...cacheDefinitions.profile_links,
    ttlSeconds: CACHE_TTLS_SECONDS.profile_links,
    staleRefresh: false,
  }),
  // The Bluesky account a profile shows (see @services/bluesky-accounts/public-account).
  public_bluesky_accounts: new ValkeyCache({
    ...cacheDefinitions.public_bluesky_accounts,
    ttlSeconds: CACHE_TTLS_SECONDS.public_bluesky_accounts,
    staleRefresh: false,
  }),
}
