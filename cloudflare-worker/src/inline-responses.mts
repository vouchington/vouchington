import { nativeVideoPath } from '@ts-shared/utils/native-video'
import { buildApiCatalogLinkset } from './api-catalog.mts'
import { edgeErrorResponse, isGeoBlocked, parseBlockedCountries } from '@vouchington/edge'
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

export const ARTICLE_REDIRECTS = new Map([
  ['ai-chat-trust-filtered', '/article/trust-signals-explained'],
  ['ai-workstation-build-guide', '/article/how-to-build-workstation-2026'],
  ['annual-fee-worth-it', '/explore/credit-card-annual-fee'],
  ['best-first-credit-card', '/explore/first-rewards-credit-card'],
  ['chase-5-24-rule-explained', '/explore/chase-5-24-rule'],
  ['credit-card-data-points-guide', '/explore/credit-cards'],
  ['credit-card-experiences-guide', '/explore/credit-cards'],
  ['data-points-explained', '/article/experiences-explained'],
  ['for-ai-practitioners', '/article/switching-ai-tools'],
  ['for-churners', '/explore/credit-cards'],
  ['for-community-creators', '/explore/community-creators'],
  ['for-curators', '/explore/curators'],
  ['for-developers', '/explore/developers'],
  ['for-families', '/explore/families'],
  ['for-hacker-news-readers', '/explore/hacker-news-readers'],
  ['for-hardware-enthusiasts', '/article/hardware-reliability-crowd-sourced'],
  ['for-influencers', '/explore/referral-landing-page'],
  ['for-lifelong-learners', '/explore/lifelong-learners'],
  ['for-podcast-listeners', '/explore/podcast-listeners'],
  ['landing-page-guide', '/explore/referral-landing-page'],
  ['social-graph-feed-curation', '/article/personalized-vs-curated'],
  ['travel-loyalty-optimization', '/explore/airline-loyalty'],
  ['voucha-chat-explained', '/article/about'],
  ['voucha-vs-reddit', '/explore/voucha-vs-reddit'],
  ['what-is-churning', '/explore/credit-card-churning'],
  ['why-chatgpt-gives-bad-advice', '/article/why-editorial-reviews-cant-be-trusted'],
  ['why-voucha', '/explore/why-voucha'],
])

function getArticleRedirect(url: URL): Response | null {
  const match = /^\/(article|md\/posts)\/([a-z0-9-]+)(\.md)?\/?$/u.exec(url.pathname)
  if (!match?.[2]) return null
  const [, prefix, slug, extension] = match
  if (prefix === 'md/posts' && extension) return null

  const destination = ARTICLE_REDIRECTS.get(slug)
  if (!destination) return null

  const redirectUrl = new URL(destination, url.origin)
  redirectUrl.search = url.search
  if (extension || prefix === 'md/posts') {
    if (destination.startsWith('/article/')) {
      redirectUrl.pathname = `${destination}.md`
    } else {
      redirectUrl.pathname = `/md${destination}`
      redirectUrl.searchParams.delete('post_types')
    }
  }
  return Response.redirect(redirectUrl, 308)
}

export function getGeoBlockedResponse(request: Request, env: Env): Response | null {
  const blockedCountries = parseBlockedCountries(env.GEO_BLOCKED_COUNTRIES)
  if (isGeoBlocked(request.headers, blockedCountries)) {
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
    const articleRedirect = getArticleRedirect(url)
    if (articleRedirect) return articleRedirect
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
