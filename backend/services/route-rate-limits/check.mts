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
  getBotChallengeAttemptMaxRequests,
  getBotChallengeAttemptWindowSeconds,
  isRouteRateLimitEnabled,
} from './config.mts'
import type { RateLimitIdentities, RouteRateLimitCategory } from './types.mts'
import onError from '@modules/on-error'
import { getRateLimitKeyDimensions } from './identity.mts'
import { keepsAddressLimit, usesMissingBotChallengeLimit } from './eligibility.mts'

export { usesMissingBotChallengeLimit }

const routeRateLimiters: Record<RouteRateLimitCategory, RateLimiter> = {
  read: new RateLimiter({ prefix: 'route-rl-read', ttlSeconds: 60 }),
  write: new RateLimiter({ prefix: 'route-rl-write', ttlSeconds: 60 }),
  sensitive: new RateLimiter({ prefix: 'route-rl-sensitive', ttlSeconds: 60 }),
  beacon: new RateLimiter({ prefix: 'route-rl-beacon', ttlSeconds: 60 }),
  oauth_callback: new RateLimiter({ prefix: 'route-rl-oauth-callback', ttlSeconds: 60 }),
}

export const BOT_CHALLENGE_ATTEMPT_ROUTE_KEY = 'bot-challenge-attempt'

export const botChallengeAttemptRateLimiter = new RateLimiter({
  prefix: 'route-rl-bot-challenge-attempt',
  ttlSeconds: 60,
})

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

const checkBotChallengeAttemptLimit = createRouteRateLimiter<RouteRateLimitPolicy>({
  hashedDimensions: new Set(['email']),
  getBackend: () => botChallengeAttemptRateLimiter,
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

async function checkPersonalThenAddress(
  checkLimit: typeof checkPublishedRouteLimit,
  routeKey: string,
  keyIdentities: Record<string, string | undefined>,
  policy: RouteRateLimitPolicy,
  options: RouteRateLimitCheckOptions,
): Promise<RouteRateLimitResult> {
  const { ip, ...personal } = keyIdentities
  // One extra Valkey round trip on success keeps personal refusals off the shared counter.
  const person = await checkLimit(routeKey, personal, policy, options)
  if (person.limited) return person

  const address = await checkLimit(
    routeKey,
    { ip },
    { ...policy, threshold: policy.threshold * getSignedInIpMultiplier() },
    options,
  )
  // The last allowed request and the first refusal can both have zero remaining.
  if (address.limited) return address
  return address.remaining < person.remaining ? address : person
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
  if (identities.missingBotChallenge && usesMissingBotChallengeLimit(routeKey, identities)) {
    const attemptPolicy: RouteRateLimitPolicy = {
      threshold: getBotChallengeAttemptMaxRequests(),
      ttlSeconds: getBotChallengeAttemptWindowSeconds(),
    }
    return checkPersonalThenAddress(
      checkBotChallengeAttemptLimit,
      BOT_CHALLENGE_ATTEMPT_ROUTE_KEY,
      keyIdentities,
      attemptPolicy,
      options,
    )
  }

  const policy = await resolvePolicy(routeKey, identities, currentUser)
  const { category } = getRouteConfig(routeKey)
  if (
    !keyIdentities.ip ||
    !keyIdentities.uid ||
    !keyIdentities.sid ||
    identities.apiKeyId ||
    identities.email ||
    category === 'beacon' ||
    category === 'oauth_callback' ||
    policy.failClosed ||
    keepsAddressLimit(routeKey)
  ) {
    return checkPublishedRouteLimit(routeKey, keyIdentities, policy, options)
  }

  return checkPersonalThenAddress(
    checkPublishedRouteLimit,
    routeKey,
    keyIdentities,
    policy,
    options,
  )
}

export { routeRateLimiters }
