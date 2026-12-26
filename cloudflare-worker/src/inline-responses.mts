import { nativeVideoPath } from '@ts-shared/utils/native-video'
import { buildApiCatalogLinkset } from './api-catalog.mts'
import { edgeErrorResponse, isGeoBlocked } from '@vouchington/edge'
import { edgeNotFoundResponse } from './edge-not-found.mts'
import { generateRobotsTxt } from './robots-txt.mts'
import { getRuntimeSentryConfigResponse } from './runtime-sentry-config.mts'
import { getSitemapOriginPath, isSitemapRoute } from './sitemap-routing.mts'
import {
  buildAgentCard,
  buildAgentSkills,
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildSecurityTxt,
  buildTrafficAdvice,
} from './specification-documents.mts'
import {
  DEV_HMR_WEBSOCKET_PATH,
  handleWebSocket,
  isDevHmrWebSocketProxyAllowed,
} from './websocket.mts'
import type { Env } from './types.mts'

/** ISO 3166-1 alpha-2 codes. Applies to every request that came through Cloudflare. */
const GEO_BLOCKED_COUNTRIES: ReadonlySet<string> = new Set([
  'CN',
  'HK',
  'IR',
  'RU',
  'KP',
  'BY',
  'SY',
  'VE',
  'CU',
  'MM',
  'SD',
])

export function getGeoBlockedResponse(request: Request): Response | null {
  if (isGeoBlocked(request.headers, GEO_BLOCKED_COUNTRIES)) {
    return edgeErrorResponse(403, 'Access denied', 'FORBIDDEN')
  }
  return null
}

// A sitemap-shaped path with no origin mapping can never be served. The caller answers it
// after the rate limit, so it skips session verification and the cache-dispatch RPC.
export function getUnservableSitemapResponse(pathname: string): Response | null {
  return isSitemapRoute(pathname) && getSitemapOriginPath(pathname) === null
    ? edgeNotFoundResponse('request-handler:sitemaps')
    : null
}

export function getStaticInlineResponse(request: Request, url: URL, env: Env): Response | null {
  const runtimeSentryConfigResponse = getRuntimeSentryConfigResponse(request, env)
  if (runtimeSentryConfigResponse) return runtimeSentryConfigResponse
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (url.pathname === nativeVideoPath) {
      return new Response(
        request.method === 'HEAD'
          ? null
          : '<!doctype html><meta name="referrer" content="no-referrer"><body style="margin:0;background:black"><video controls playsinline preload="none" style="width:100%;height:100vh;display:block"></video>',
        {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        },
      )
    }
  }
  const pathname = url.pathname
  if (pathname === '/robots.txt') {
    const siteOrigin = env.SITE_ORIGIN ?? 'https://voucha.ai'
    const noIndex = env.NOINDEX?.toLowerCase() === 'true'
    return new Response(generateRobotsTxt(siteOrigin, { noIndex }), {
      headers: { 'content-type': 'text/plain' },
    })
  }

  if (pathname === '/llms.txt') {
    return new Response(buildLlmsTxt(env), {
      headers: { 'content-type': 'text/markdown; charset=utf-8' },
    })
  }

  if (pathname === '/llms-full.txt') {
    return new Response(buildLlmsFullTxt(env), {
      headers: { 'content-type': 'text/markdown; charset=utf-8' },
    })
  }

  if (pathname === '/.well-known/security.txt') {
    return new Response(buildSecurityTxt(env), {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }

  if (pathname === '/.well-known/api-catalog') {
    return new Response(JSON.stringify(buildApiCatalogLinkset(env)), {
      headers: { 'content-type': 'application/linkset+json; charset=utf-8' },
    })
  }

  if (pathname === '/.well-known/traffic-advice') {
    return new Response(buildTrafficAdvice(env), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    })
  }

  if (pathname === '/.well-known/agent-card.json') {
    return new Response(buildAgentCard(env), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    })
  }

  if (pathname === '/.well-known/agent-skills.json') {
    return new Response(buildAgentSkills(env), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    })
  }

  return null
}

export async function handleWebSocketRequest(
  request: Request,
  url: URL,
  env: Env,
): Promise<Response | null> {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return null
  }
  if (url.pathname !== DEV_HMR_WEBSOCKET_PATH || !isDevHmrWebSocketProxyAllowed(env)) {
    return edgeErrorResponse(
      400,
      'WebSocket proxy is disabled outside local development HMR',
      'INVALID_INPUT',
    )
  }
  return handleWebSocket(request, url, env)
}
