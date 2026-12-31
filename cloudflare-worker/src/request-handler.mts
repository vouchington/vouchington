import { routeAdmittedRequest } from './admitted-request.mts'
import type { BotTier } from './bot-tier.mts'
import { appendHeaders, NO_STORE_HEADERS, withHeaders } from '@vouchington/edge'
import { checkStagingAccess, getBasicAuthRateLimitRejection } from './basic-auth.mts'
import { takeStagingLoginCookie } from './staging-login-cookie.mts'
import { getGeoBlockedResponse, handleWebSocketRequest } from './inline-responses.mts'
import { getMaintenanceResponse } from './maintenance.mts'
import { getCanonicalSitemapUrl, rejectRemovedSideloadRoute } from './routing.mts'
import { resolveStagingCanaryControl } from './staging-canary.mts'
import type { EdgeExecutionContext, Env } from './types.mts'

export async function fetchInner(
  incomingRequest: Request,
  env: Env,
  context: EdgeExecutionContext,
  requestId: string,
  botTier: BotTier | null,
  cspNonce: string,
  webCsp: string,
): Promise<Response> {
  // Taken off first, so nothing below (WebSockets included) can forward it.
  const staging = takeStagingLoginCookie(incomingRequest)
  let request = staging.request
  const url = new URL(request.url)
  const canonicalSitemapUrl = getCanonicalSitemapUrl(url)
  const websocketResponse = await handleWebSocketRequest(request, url, env)
  if (websocketResponse) return websocketResponse
  const canaryControl = resolveStagingCanaryControl(request, env)
  if ('response' in canaryControl) return canaryControl.response
  request = canaryControl.request
  const canaryFault = canaryControl.fault

  const preAuthResponse = getPreAuthResponse(request, url, env)
  if (preAuthResponse) return preAuthResponse
  const ip = request.headers.get('cf-connecting-ip')
  const basicAuthRateLimit = await getBasicAuthRateLimitRejection(request, env, url, ip)
  if (basicAuthRateLimit.response) return basicAuthRateLimit.response
  const access = await checkStagingAccess(request, env, url, staging.loginCookies)
  if (access.denial) return access.denial
  const response = await routeAdmittedRequest({
    botTier,
    canaryFault,
    canonicalSitemapUrl,
    context,
    cspNonce,
    env,
    gateConsumedRateLimit: basicAuthRateLimit.applies,
    ip,
    request,
    requestId,
    url,
    webCsp,
  })
  if (!access.setCookie) return response
  // A response that carries the login cookie belongs to one browser.
  return withHeaders(appendHeaders(response, [['set-cookie', access.setCookie]]), NO_STORE_HEADERS)
}

/** Responses that need no credentials and must not consume a rate limit, in order of precedence. */
function getPreAuthResponse(request: Request, url: URL, env: Env): Response | null {
  return (
    getMaintenanceResponse(request, env) ??
    rejectRemovedSideloadRoute(url.pathname) ??
    getGeoBlockedResponse(request, env)
  )
}
