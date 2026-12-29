import { cacheDefinitions } from '@data-stores/valkey/cache-definitions'
import { ValkeyCache } from '@data-stores/valkey/cache'
import {
  getLandingPageAnalyticsCacheTtlSeconds,
  LANDING_PAGE_ANALYTICS_DEFAULT_CACHE_TTL_SECONDS,
} from './config.mts'
import type { ComputedLandingPageAnalytics } from './types.mts'

const cache = new ValkeyCache({
  ...cacheDefinitions.landing_page_analytics,
  ttlSeconds: LANDING_PAGE_ANALYTICS_DEFAULT_CACHE_TTL_SECONDS,
})

export async function readCachedLandingPageAnalytics(
  landingPageId: string,
): Promise<ComputedLandingPageAnalytics | null> {
  return (await cache.get(landingPageId)) as ComputedLandingPageAnalytics | null
}

export async function writeCachedLandingPageAnalytics(
  landingPageId: string,
  analytics: ComputedLandingPageAnalytics,
): Promise<void> {
  await cache.set(landingPageId, analytics, getLandingPageAnalyticsCacheTtlSeconds())
}
