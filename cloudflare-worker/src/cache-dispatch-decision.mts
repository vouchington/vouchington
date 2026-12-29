import { hasAuthCookies } from './auth/jwt.mts'
import type { BotTier } from './bot-tier.mts'
import { getCachePolicy, type CachePolicy } from './cache-policy.mts'
import { canUseCache, hasReferralAttributionSignal, isRscRequest } from './cache-route-policy.mts'
import { declaresNativeClient } from './client-info.mts'
import { isCachePlaceholderNonceValid } from './env-validation.mts'
import { WORKER_REQUEST_CONFIG } from './request-config.mts'
import type { RouteTarget } from './routing.mts'
import { isNextImageOptimizerPath, isStaticWebAssetPath } from './static-web-assets.mts'
import type { Env } from './types.mts'

interface CacheDispatchDecision {
  cachePolicy: CachePolicy
  canDispatchToCache: boolean
  isEffectivelyFullyCachedRoute: boolean
  isRsc: boolean
}

export function decideCacheDispatch(input: {
  botTier: BotTier | null
  deviceToken: string | null
  env: Env
  hasFeatureFlagOverrideCookie: boolean
  isAuthenticated: boolean
  request: Request
  sessionToken: string | null
  target: RouteTarget
  url: URL
}): CacheDispatchDecision {
  const { env, isAuthenticated, request, target, url } = input
  const pathname = url.pathname
  const cachePolicy = getCachePolicy({
    pathname,
    botTier: input.botTier,
    isAuthenticated,
    hasReferralAttributionSignal: hasReferralAttributionSignal(url),
    hasFeatureFlagOverrideCookie: input.hasFeatureFlagOverrideCookie,
    hasUnverifiedSessionCookies:
      !isAuthenticated && hasAuthCookies(input.sessionToken, input.deviceToken),
    ...WORKER_REQUEST_CONFIG,
  })

  const isEffectivelyFullyCachedRoute =
    cachePolicy.fullyCachedRoute && (target !== 'web' || isStaticWebAssetPath(pathname))

  // Web dispatch fails closed without a sufficiently long CSP nonce (same check as env warnings).
  const canUseCachedOriginForWeb =
    target !== 'web' || isCachePlaceholderNonceValid(env.CACHE_PLACEHOLDER_NONCE)
  // Header-less RPC cannot relay RSC navigation state; keep RSC out until staging verifies nonce
  // behavior for reconstructed requests.
  const isRsc = isRscRequest(request, url)
  const canDispatchToCache =
    canUseCachedOriginForWeb &&
    !isNextImageOptimizerPath(pathname) &&
    !(target === 'backend' && isPrivateBackendRequest(request.headers)) &&
    !(target === 'web' && pathname === '/' && request.headers.has('authorization')) &&
    !isRsc &&
    cachePolicy.audience !== null &&
    canUseCache(request, cachePolicy.mode) &&
    (!cachePolicy.fullyCachedRoute || isEffectivelyFullyCachedRoute)

  return { cachePolicy, canDispatchToCache, isEffectivelyFullyCachedRoute, isRsc }
}

/** Basic credentials only open the staging gate; any other scheme authenticates to the backend. */
function isPrivateBackendRequest(headers: Headers): boolean {
  const authorization = headers.get('authorization')
  return (
    (authorization !== null && !/^basic\s/i.test(authorization)) || declaresNativeClient(headers)
  )
}
