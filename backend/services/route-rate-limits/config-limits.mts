import type { RouteRateLimitCategory } from './types.mts'

export const ANON_ROUTE_RATE_LIMIT_DEFAULTS = {
  thresholds: {
    read: 180,
    write: 15,
    sensitive: 5,
    beacon: 600,
    oauth_callback: 300,
  } satisfies Record<RouteRateLimitCategory, number>,
  ttlSeconds: 60,
  attestedMultiplier: 1,
} as const

export const ACTIVITYPUB_INBOX_LIMITS = {
  attemptMaxRequests: { min: 1, max: 10_000 },
  attemptWindowSeconds: { min: 1, max: 3_600 },
  maxRequests: { min: 1, max: 10_000 },
  windowSeconds: { min: 1, max: 3_600 },
} as const

export const FOLLOWER_DISTRIBUTION_LIMITS = {
  maxRequests: { min: 1, max: 100 },
  windowSeconds: { min: 1, max: 3_600 },
} as const

export const BOT_CHALLENGE_ATTEMPT_LIMITS = {
  maxRequests: { min: 1, max: 1_000 },
  windowSeconds: { min: 1, max: 3_600 },
} as const

export const ATTESTED_MULTIPLIER_LIMITS = { min: 1, max: 100 } as const
