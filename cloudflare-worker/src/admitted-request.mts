import { hasReferralAttributionSignal } from './cache-route-policy.mts'
import { verifyBackendSessionTokens } from './auth/jwt.mts'
import { ensureSession } from './auth/session-mint.mts'
import type { BotTier } from './bot-tier.mts'
import { dispatchToCachedOrigin } from './cache-dispatch.mts'
import { decideCacheDispatch } from './cache-dispatch-decision.mts'
import { getCacheDispatchUrl } from './cache-dispatch-url.mts'
import { parseCookies, withHeaders } from '@vouchington/edge'
import { handleCachePurgeRequest } from './cache-purge-route.mts'
import { resolveCacheUiLocale } from './edge-ui-locale.mts'
import {
  getIdentityRateLimitRejection,
  getUnknownBotRateLimitRejection,
  getServerActionRateLimitRejection,
} from './identity-rate-limit-rejection.mts'
import { isExternalServerToServerIngress } from './external-server-ingress.mts'
import { getStaticInlineResponse, getUnservableSitemapResponse } from './inline-responses.mts'
import { runOriginBypass } from './origin-bypass.mts'
import { isProductionMode } from './production-mode.mts'
import { getRouteTarget, RSS_ROUTE_RE } from './routing.mts'
import { handleSentryTunnel } from './sentry-tunnel.mts'
import { EDGE_CACHE_CANARY_PATH, type StagingCanaryFault } from './staging-canary.mts'
import type { EdgeExecutionContext, Env } from './types.mts'

type AdmittedRequest = {
  botTier: BotTier | null
  canaryFault: StagingCanaryFault | null
  canonicalSitemapUrl: URL | null
  context: EdgeExecutionContext
  cspNonce: string
  env: Env
  /** The staging gate already counted this request against the identity limiter. */
  gateConsumedRateLimit: boolean
  ip: string | null
  request: Request
  requestId: string
  url: URL
  webCsp: string
}

/** Everything behind the staging gate. */
export async function routeAdmittedRequest({
  botTier,
  canaryFault,
  canonicalSitemapUrl,
  context,
  cspNonce,
  env,
  gateConsumedRateLimit,
  ip,
  request,
  requestId,
  url,
  webCsp,
}: AdmittedRequest): Promise<Response> {
  const method = request.method
  const pathname = url.pathname
  const isExternalIngress = isExternalServerToServerIngress(method, pathname)
  const getRejection = (exempt: boolean, serverAction = false) =>
    gateConsumedRateLimit
      ? Promise.resolve(null)
      : getIdentityRateLimitRejection(env, method, pathname, ip, exempt, botTier, serverAction)
  if (canaryFault === 'unexpected-throw') throw new Error('Injected staging canary failure')
  // Serve Worker-owned responses before session, cache-dispatch, and rate-limit decisions.
  const staticInlineResponse = getStaticInlineResponse(request, url, env)
  if (staticInlineResponse) return staticInlineResponse
  // Early in-worker interceptions must rate-limit before getRouteTarget(). Cache purge calls
  // CachedOrigin.purge() directly; other /infra/* routes proxy to the backend.
  const getInterceptResponse = async (handler: () => Promise<Response>) =>
    (await getRejection(false)) ?? handler()
  if (pathname === '/monitoring' && method === 'POST') {
    return getInterceptResponse(() => handleSentryTunnel(request, env))
  }
  if (pathname === '/infra/cache-purge' && method === 'POST') {
    // Secret-gated internal purge route. It must not share the public anonymous POST
    // rate-limit bucket, or a burst of legitimate purges is 429'd before the secret check
    // and leaves stale Workers Cache entries until TTL or retry.
    return handleCachePurgeRequest(request, env, context, canaryFault)
  }
  const target = getRouteTarget(url.pathname)
  const unservableSitemap = getUnservableSitemapResponse(pathname)
  if (unservableSitemap) {
    const rejection = await getRejection(false)
    return (
      rejection ??
      (await getUnknownBotRateLimitRejection(env, method, pathname, ip, botTier)) ??
      unservableSitemap
    )
  }
  const countryCode = request.headers.get('cf-ipcountry')
  const cookieHeader = request.headers.get('cookie')
  const cookies = parseCookies(cookieHeader)
  const deviceToken = cookies.get('dt') ?? null
  const sessionToken = cookies.get('st') ?? null
  const tokenPayloads = await verifyBackendSessionTokens(deviceToken, sessionToken, env)
  const { devicePayload, sessionPayload, sessionCachePayload } = tokenPayloads
  const { cachePolicy, canDispatchToCache, isEffectivelyFullyCachedRoute, isRsc } =
    decideCacheDispatch({
      botTier,
      deviceToken,
      env,
      hasFeatureFlagOverrideCookie: cookies.has('ff'),
      isAuthenticated: Boolean(sessionCachePayload),
      request,
      sessionToken,
      target,
      url,
    })

  const isServerAction = target === 'web' && method === 'POST' && request.headers.has('next-action')
  // Keep the existing exemption limited to fully cached GETs without attribution signals.
  const exempt =
    method === 'GET' &&
    cachePolicy.fullyCachedRoute &&
    canDispatchToCache &&
    !hasReferralAttributionSignal(url)
  const rateLimitRejection =
    gateConsumedRateLimit && isServerAction
      ? await getServerActionRateLimitRejection(env, method, pathname, ip)
      : await getRejection(exempt, isServerAction)
  if (rateLimitRejection) return rateLimitRejection

  const edgeSession =
    botTier !== null || isExternalIngress
      ? ({ kind: 'anon-passthrough' } as const)
      : await ensureSession(cookies, sessionCachePayload, devicePayload, sessionPayload, env)
  const isProduction = isProductionMode(env)

  const originUrl = getBotOriginUrl(url, botTier)

  if (canDispatchToCache && cachePolicy.audience) {
    const dispatchUrl = getCacheDispatchUrl(canonicalSitemapUrl ?? originUrl)
    const dispatchedResponse = await dispatchToCachedOrigin({
      audience: cachePolicy.audience,
      botTier,
      canaryFault,
      context,
      cspNonce,
      dispatchUrl,
      normalizedRss: RSS_ROUTE_RE.test(pathname) && dispatchUrl.href !== request.url,
      ifNoneMatch: request.headers.get('if-none-match'),
      edgeSession,
      env,
      ip,
      isProduction,
      isRsc,
      lang: resolveCacheUiLocale(request, pathname, cachePolicy.audience),
      method,
      requestId,
      target,
    })
    return pathname === EDGE_CACHE_CANARY_PATH
      ? withHeaders(dispatchedResponse, { 'cache-control': 'no-store, max-age=0, must-revalidate' })
      : dispatchedResponse
  }

  return runOriginBypass({
    botTier,
    cachePolicy,
    canonicalSitemapUrl,
    countryCode,
    cspNonce,
    edgeSession,
    env,
    forceStripAllCookies: isExternalIngress,
    ip,
    isEffectivelyFullyCachedRoute,
    isProduction,
    request: originUrl === url ? request : new Request(originUrl, request),
    requestId,
    target,
    url,
    webCsp,
  })
}

// RSS needs the original query on bypass. On cache fills we record any change to the URL.
function getBotOriginUrl(url: URL, botTier: BotTier | null): URL {
  if (botTier === null || RSS_ROUTE_RE.test(url.pathname) || !url.searchParams.has('referrer'))
    return url
  const origin = new URL(url)
  origin.searchParams.delete('referrer')
  return origin
}
