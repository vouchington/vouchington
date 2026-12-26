import '@data-stores/valkey-core/app-integration'

import { Buffer } from 'node:buffer'
import type { GlideClient, GlideString } from '@valkey/valkey-glide'
import { expireKeysWithNoExpiry } from 'valkyries'
import { bloomValkeyClient } from './clients.mts'

export { normalizeBloomCheckResult, ValkeyBloomFilter } from 'valkyries/bloom-filter'

const BOOKMARK_LIVE_KEY_SCAN_PATTERN = 'bloom-filter:user-bookmarks:*'
const SCAN_COUNT = 500

/**
 * Attach a defensive TTL to any `bloom-filter:user-bookmarks:*` live key left behind by a backfill
 * that died between `rebuildFromStream()`'s atomic RENAME and the separate `EXPIRE` that sets the
 * live key's own TTL (`backend/services/bookmarks/bloom-filter.mts`). Without this, such a key
 * would sit with no TTL forever on a shared `noeviction` instance rather than self-expiring within
 * `ttlSeconds`.
 *
 * The scan pattern also matches that same filter's `:building` key
 * (`valkyries` builds `bloom-filter:${name}` and `bloom-filter:${name}:building` off the same
 * name). `:building` keys are excluded: `valkyries` gives each one its own, shorter expiry, and the
 * bookmark TTL must never apply to it.
 *
 * Uses `EXPIRE key <ttl> NX` ("set the expiry only if the key currently has none"), so it is safe to
 * call redundantly or concurrently and never disturbs a live key that already carries a TTL.
 */
export async function expireBookmarkBloomFiltersMissingTtl(
  ttlSeconds: number,
  client: GlideClient = bloomValkeyClient,
): Promise<void> {
  await expireKeysWithNoExpiry(client, {
    pattern: BOOKMARK_LIVE_KEY_SCAN_PATTERN,
    ttl: ttlSeconds,
    scanCount: SCAN_COUNT,
    shouldExpire: key => !decodeKey(key).endsWith(':building'),
  })
}

function decodeKey(key: GlideString): string {
  // The upstream helper scans with Decoder.Bytes, so keep the Bloom-specific predicate decoder
  // local even though Vouchington's own bloom client normally uses the default string decoder.
  return typeof key === 'string' ? key : Buffer.from(key).toString('utf8')
}
