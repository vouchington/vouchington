import {
  decodeSessionJwt,
  decodeDeviceJwt,
  verifyDeviceJwt,
  verifySessionJwt,
  type DeviceTokenPayload,
  type SessionTokenPayload,
} from '@ts-shared/session-jwt'
import { isDeployedWorkerEnvironment } from '../production-mode.mts'
import type { Env } from '../types.mts'
import { logger } from '@ts-shared/utils/logger'

let sessionJwtVerificationErrorLogged = false

export type SessionCachePayload = {
  uid: string
  tt?: number
  rol?: readonly string[]
  mpl?: string | null
}

type BackendSessionTokenPayloads = {
  devicePayload: DeviceTokenPayload | null
  sessionPayload: SessionTokenPayload | null
  sessionCachePayload: SessionCachePayload | null
}

// Classifies an already-verified device/session pair for authenticated cache bypass.
// Only matching device identities with a user and session produce cache claims.
const deriveSessionCachePayload = (
  devicePayload: DeviceTokenPayload | null,
  sessionPayload: SessionTokenPayload | null,
): SessionCachePayload | null => {
  if (!devicePayload) {
    return null
  }
  if (!sessionPayload) {
    return null
  }

  if (devicePayload.did !== sessionPayload.did) {
    return null
  }

  if (typeof sessionPayload.uid !== 'string' || sessionPayload.uid.length === 0) {
    return null
  }

  if (typeof sessionPayload.sid !== 'string' || sessionPayload.sid.length === 0) {
    return null
  }

  return {
    uid: sessionPayload.uid,
    tt: sessionPayload.tt,
    rol: sessionPayload.rol,
    mpl: sessionPayload.mpl,
  }
}

// Verifies the backend-signed dt/st pair exactly once per request and folds in the derived
// cache-classification payload, so callers needing both never re-run crypto for the second one.
// Only runs when BOTH cookies are present — a lone dt is checked independently, and only after
// rate-limiting, by session-mint.mts's isBackendIssuedAnonSession (see its doc comment); verifying
// it here too would spend an RSA verify on every rate-limited/bot/federation dt-only request
// before any decision needs it. See docs/overview/architecture/anon-html-edge-caching-csp.md for
// why the dt+st pair is verified at all.
//
// Verifies the backend-signed dt/st pair once per request. Returns all three derived
// payloads — the cache-classification payload (authenticated-only) and the raw device/session
// payloads for callers that need the anon-passthrough decision without re-running crypto.
// Cache classification only: this does NOT authenticate the user. The backend
// remains authoritative for real session validity and revocation.
export const verifyBackendSessionTokens = async (
  deviceToken: string | null,
  sessionToken: string | null,
  env: Env,
): Promise<BackendSessionTokenPayloads> => {
  if (!deviceToken || !sessionToken) {
    return { devicePayload: null, sessionPayload: null, sessionCachePayload: null }
  }

  try {
    const jwtOptions = {
      env,
      mode: isDeployedWorkerEnvironment(env) ? 'production' : 'development',
    } as const
    const [devicePayload, sessionPayload] = await Promise.all([
      verifyDeviceJwt(deviceToken, jwtOptions),
      verifySessionJwt(sessionToken, jwtOptions),
    ])
    return {
      devicePayload,
      sessionPayload,
      sessionCachePayload: deriveSessionCachePayload(devicePayload, sessionPayload),
    }
  } catch (err) {
    if (!sessionJwtVerificationErrorLogged) {
      // The message alone: a JWT library error carries the decoded payload as its cause.
      logger.error('Session JWT verification failed', {
        error_message: err instanceof Error ? err.message : String(err),
      })
      sessionJwtVerificationErrorLogged = true
    }
    return { devicePayload: null, sessionPayload: null, sessionCachePayload: null }
  }
}

// True when `sessionToken` decodes (WITHOUT signature/expiry verification) to a payload
// claiming a real user (`uid` non-null). A validly-signed `st` with `uid: null` is the normal
// state for a returning anonymous visitor (see session-mint.mts's isBackendIssuedAnonSession,
// which treats it as an ordinary passthrough, not an error) and must not be flagged here —
// only a token that once claimed authentication indicates a real auth attempt worth forcing a
// cache bypass for. Undecodable/garbage tokens also return false: they carry no auth claim to
// lose, so they're indistinguishable from "no session cookie" for this purpose. Decoding
// without verifying is safe here because the result only ever widens a cache *bypass* decision
// (never grants access) — see verifyBackendSessionTokens's doc comment.
const isAuthShapedSessionToken = (sessionToken: string | null): boolean => {
  if (!sessionToken) return false
  const decoded = decodeSessionJwt(sessionToken)
  return decoded !== null && decoded.uid !== null
}

/** Refresh-shaped cookies only force cache bypass; the backend verifies all authority. */
function isAuthShapedDeviceToken(deviceToken: string | null): boolean {
  const decoded = deviceToken ? decodeDeviceJwt(deviceToken) : null
  return (
    decoded?.client === 'web' &&
    typeof decoded.refresh_uid === 'string' &&
    typeof decoded.refresh_sid === 'string'
  )
}

export function hasAuthCookies(sessionToken: string | null, deviceToken: string | null): boolean {
  return isAuthShapedSessionToken(sessionToken) || isAuthShapedDeviceToken(deviceToken)
}
