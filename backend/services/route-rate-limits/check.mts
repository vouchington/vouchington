import { RateLimiter } from '@data-stores/valkey-rate-limiter'
import {
  createRouteRateLimiter,
  type RouteRateLimitCheckOptions,
  type RouteRateLimitResult,
  type RouteRateLimitPolicy,
} from '@vouchington/rate-limit'
import { computeTrustTier, type TrustTierUser } from '@services/user-rate-limits/trust-tier'
import { getUserRateLimitContext } from '@services/user-rate-limits/context'
import { getRateLimitThreshold, getRateLimitTtl } from '@services/user-rate-limits/config'
import {
  getRouteConfig,
  getSignedInIpMultiplier,
  getAnonThreshold,
  getAnonTtl,
  getAttestedMultiplier,
  isRouteRateLimitEnabled,
} from './config.mts'
import type { RateLimitIdentities, RouteRateLimitCategory } from './types.mts'
import onError from '@modules/on-error'
import { getRateLimitKeyDimensions } from './identity.mts'

const routeRateLimiters: Record<RouteRateLimitCategory, RateLimiter> = {
  read: new RateLimiter({ prefix: 'route-rl-read', ttlSeconds: 60 }),
  write: new RateLimiter({ prefix: 'route-rl-write', ttlSeconds: 60 }),
  sensitive: new RateLimiter({ prefix: 'route-rl-sensitive', ttlSeconds: 60 }),
  beacon: new RateLimiter({ prefix: 'route-rl-beacon', ttlSeconds: 60 }),
  oauth_callback: new RateLimiter({ prefix: 'route-rl-oauth-callback', ttlSeconds: 60 }),
}

const checkPublishedRouteLimit = createRouteRateLimiter<RouteRateLimitPolicy>({
  hashedDimensions: new Set(['email']),
  getBackend(routeKey) {
    return routeRateLimiters[getRouteConfig(routeKey).category]
  },
  onError,
  resolvePolicy(_routeKey, _identities, policy) {
    return policy
  },
})

async function resolvePolicy(
  routeKey: string,
  identities: RateLimitIdentities,
  currentUser: TrustTierUser | null,
): Promise<RouteRateLimitPolicy> {
  const routeEntry = getRouteConfig(routeKey)
  const { category } = routeEntry
  const multiplier = routeEntry.multiplier ?? 1

  let threshold: number
  let ttlSeconds: number

  if (category === 'oauth_callback' || category === 'beacon') {
    threshold = getAnonThreshold(category)
    ttlSeconds = routeEntry.ttlSeconds ?? getAnonTtl(category)
  } else if (typeof identities.userTrustTier === 'number') {
    threshold = Math.ceil(getRateLimitThreshold(category, identities.userTrustTier) * multiplier)
    ttlSeconds = routeEntry.ttlSeconds ?? getRateLimitTtl(category)
  } else if (currentUser) {
    const context = await getUserRateLimitContext(currentUser.id)
    const tier = computeTrustTier(currentUser, context)
    threshold = Math.ceil(getRateLimitThreshold(category, tier) * multiplier)
    ttlSeconds = routeEntry.ttlSeconds ?? getRateLimitTtl(category)
  } else {
    threshold = Math.ceil(getAnonThreshold(category) * multiplier)
    ttlSeconds = routeEntry.ttlSeconds ?? getAnonTtl(category)
  }

  if (
    category !== 'oauth_callback' &&
    category !== 'beacon' &&
    identities.deviceClass === 'attested'
  ) {
    threshold = Math.ceil(threshold * getAttestedMultiplier())
  }
  return { threshold, ttlSeconds, failClosed: routeEntry.failClosed }
}

// Include routes inferred by HTTP method as well as registered auth routes.
function keepsAddressLimit(routeKey: string): boolean {
  const path = routeKey.slice(routeKey.indexOf(':') + 1)
  return (
    !path.startsWith('/api/v1/') ||
    path.startsWith('/api/v1/auth/') ||
    path.startsWith('/api/v1/oauth/') ||
    path === '/api/v1/session' ||
    path.startsWith('/api/v1/app-attestation/') ||
    path.startsWith('/api/v1/my/email-addresses') ||
    path === '/api/v1/email-unsubscribe' ||
    path.startsWith('/api/v1/communities/invite-') ||
    path.includes('verification') ||
    path.includes('recovery')
  )
}

export async function checkRouteRateLimit(
  routeKey: string,
  identities: RateLimitIdentities,
  currentUser: TrustTierUser | null,
  options: RouteRateLimitCheckOptions = {},
): Promise<RouteRateLimitResult> {
  if (!isRouteRateLimitEnabled()) {
    return { limited: false, retryAfterSeconds: 0, limit: 0, remaining: 0 }
  }

  const keyIdentities = getRateLimitKeyDimensions(identities)
  const policy = await resolvePolicy(routeKey, identities, currentUser)
  const { category } = getRouteConfig(routeKey)
  const { ip, ...personal } = keyIdentities
  if (
    !ip ||
    !personal.uid ||
    !personal.sid ||
    identities.apiKeyId ||
    identities.email ||
    category === 'beacon' ||
    category === 'oauth_callback' ||
    policy.failClosed ||
    keepsAddressLimit(routeKey)
  ) {
    return checkPublishedRouteLimit(routeKey, keyIdentities, policy, options)
  }

  // One extra Valkey round trip on success keeps personal refusals off the shared counter.
  const person = await checkPublishedRouteLimit(routeKey, personal, policy, options)
  if (person.limited) return person

  const address = await checkPublishedRouteLimit(
    routeKey,
    { ip },
    { ...policy, threshold: policy.threshold * getSignedInIpMultiplier() },
    options,
  )
  // The last allowed request and the first refusal can both have zero remaining.
  if (address.limited) return address
  return address.remaining < person.remaining ? address : person
}

export { routeRateLimiters }
