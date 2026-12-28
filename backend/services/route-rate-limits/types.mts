import type { DeviceClass } from '@ts-shared/session-jwt'

export type RouteRateLimitCategory = 'read' | 'write' | 'sensitive' | 'oauth_callback' | 'beacon'

export type RouteRateLimitEntry = {
  category: RouteRateLimitCategory
  multiplier?: number
  ttlSeconds?: number
  /** Reject the request when the limiter cannot be consulted, instead of failing open. */
  failClosed?: boolean
}

export type RateLimitIdentities = {
  ip?: string
  deviceId?: string
  sessionId?: string
  userId?: string
  userTrustTier?: number
  apiKeyId?: string
  /** Extra dimension for auth routes: rate-limits per email to prevent per-account brute force */
  email?: string
  /** Attested device class from Apple App Attest — used to apply the attested multiplier */
  deviceClass?: DeviceClass
  /** Request will be refused solely because a required low-score bot challenge token is missing. */
  missingBotChallenge?: boolean
}
