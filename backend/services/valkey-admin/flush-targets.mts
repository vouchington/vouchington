import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import type { FlushTargetPrefixRegistry, ServiceFlushConcern } from './concerns.mts'

export const CACHE_GROUPS = Object.entries(
  Object.groupBy(
    Object.values(cacheDefinitions).filter(definition => 'adminGroup' in definition),
    definition => definition.adminGroup,
  ),
).map(([name, definitions]) => ({
  name,
  prefixes: definitions.map(definition => definition.prefix),
}))

export const CACHE_FLUSH_PREFIXES = CACHE_GROUPS.flatMap(group => [...group.prefixes])

export const SERVICE_FLUSH_TARGET_PREFIXES = {
  caches: CACHE_FLUSH_PREFIXES.map(prefix => `cache:${prefix}:`),
  'recently-viewed': ['recently-viewed:'],
  blooms: ['bloom-filter:', 'bookmark-bloom-ready:', 'bookmark-bloom-rebuild-token:'],
  'rate-limiter': ['rate-limiter:'],
  'dynamic-config': ['dynamic-config:'],
  sessions: ['voucha:jwt-stale:', 'voucha:jwt-revoked:', 'mfa-reauth:', 'app-attest-req-nonce:'],
} satisfies Record<ServiceFlushConcern, readonly string[]>

export function createFlushTargetPrefixRegistry(
  queuePrefixes: readonly string[],
): FlushTargetPrefixRegistry {
  return { ...SERVICE_FLUSH_TARGET_PREFIXES, queues: [...queuePrefixes] }
}
