'use client'

import { parseCookies, serializeCookie } from '@vouchington/utils/cookies'
import {
  FF_COOKIE,
  parseFeatureFlagCookie,
  encodeFeatureFlagCookie,
  type FeatureFlags,
} from './shared'

const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60

/** The raw `ff` value, or `undefined` when it is absent. */
function readCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined
  return parseCookies(document.cookie).get(FF_COOKIE)
}

/** Write the `ff` cookie. The encoded value is base64, so it needs no escaping. */
function writeCookie(value: string, maxAge = COOKIE_MAX_AGE_SECONDS): void {
  if (typeof document === 'undefined') return

  document.cookie = serializeCookie(FF_COOKIE, value, {
    httpOnly: false,
    maxAge,
    path: '/',
    sameSite: 'lax',
    secure: window.location.protocol === 'https:',
  })
}

/**
 * Read feature-flag overrides from the `ff` cookie.
 *
 * **SSR safety**: This function calls `readCookie()` which reads `document.cookie`.
 * It must only be called from client-side code. Any component that uses it must be
 * wrapped in `dynamic(() => import(...), { ssr: false })` at the call site, or defer
 * the call to a `useEffect`. Calling during SSR will throw or produce a hydration mismatch.
 */
export function getFeatureFlagOverrides(): FeatureFlags {
  const value = readCookie()
  if (!value) return {}
  return parseFeatureFlagCookie(value)
}

/** Stable empty-flags sentinel for use as `getServerSnapshot` in `useSyncExternalStore`. */
export const EMPTY_FEATURE_FLAGS: FeatureFlags = {}

/** Server-side snapshot for `useSyncExternalStore` — always returns the stable empty sentinel. */
export function getFeatureFlagServerSnapshot(): FeatureFlags {
  return EMPTY_FEATURE_FLAGS
}

let snapshotRaw: string | undefined
let snapshotCache: FeatureFlags = EMPTY_FEATURE_FLAGS

/**
 * Stable snapshot function for use with `useSyncExternalStore`.
 *
 * Returns the same object reference as long as the raw cookie value has not changed,
 * satisfying React's requirement that getSnapshot returns a cached/stable reference.
 * Server-side (where `document.cookie` is unavailable), returns the cached empty object.
 */
export function getFeatureFlagSnapshot(): FeatureFlags {
  const raw = readCookie()
  if (raw === snapshotRaw) return snapshotCache
  snapshotRaw = raw
  snapshotCache = raw ? parseFeatureFlagCookie(raw) : {}
  return snapshotCache
}

/** Set a single feature-flag override in the `ff` cookie. Client-only — see {@link getFeatureFlagOverrides}. */
export function setFeatureFlagOverride(name: string, value: boolean): void {
  const overrides = getFeatureFlagOverrides()
  overrides[name] = value
  writeCookie(encodeFeatureFlagCookie(overrides))
}

/** Remove a single feature-flag override from the `ff` cookie. Client-only — see {@link getFeatureFlagOverrides}. */
export function removeFeatureFlagOverride(name: string): void {
  const overrides = getFeatureFlagOverrides()
  const { [name]: _, ...rest } = overrides
  if (Object.keys(rest).length === 0) {
    clearAllFeatureFlagOverrides()
  } else {
    writeCookie(encodeFeatureFlagCookie(rest))
  }
}

/** Remove all feature-flag overrides by deleting the `ff` cookie. Client-only — see {@link getFeatureFlagOverrides}. */
export function clearAllFeatureFlagOverrides(): void {
  writeCookie('', 0)
}
