import {
  deriveCacheTags,
  LEGAL_REMOVAL_TAG,
  type CacheTagRouteContext,
} from '@ts-shared/cache/cache-tags'
import { isValidCacheTag } from '@vouchington/utils/cache-tags'
import {
  edgeErrorResponse,
  finalizeCachedOriginResponse as finalizeEdgeCachedOriginResponse,
} from '@vouchington/edge'
import { getCacheTtlSecondsForAudience, type CacheAudience } from './cache-policy.mts'
import {
  INTERNAL_CACHE_VARY_HEADER,
  VOUCHA_SAFE_SHARED_CACHE_VARY_TOKENS,
} from './cache-headers.mts'
import { WORKER_REQUEST_CONFIG } from './request-config.mts'
import { RSS_ROUTE_RE, type RouteTarget } from './routing.mts'
import type { Env } from './types.mts'
import { isHtmlResponse, isInvalidWebDocumentResponse } from './web-document-response.mts'
import { isCachePlaceholderNonceValid } from './env-validation.mts'

// Only an explicitly acknowledged, credential-free document fill can replace Next's
// dynamic rendering default. Other private directives and the edge package's checks
// for Set-Cookie and unsupported Vary dimensions still apply.
function prepareDocument(response: Response, env: Env): Response {
  if (!response.headers.has('x-voucha-public-document')) return response
  const headers = new Headers(response.headers)
  if (
    headers.get('x-voucha-public-document') === '1' &&
    response.status === 200 &&
    isHtmlResponse(response) &&
    isCachePlaceholderNonceValid(env.CACHE_PLACEHOLDER_NONCE) &&
    headers.get('cache-control') === 'private, no-cache, no-store, max-age=0, must-revalidate'
  ) {
    headers.delete('cache-control')
  }
  headers.delete('x-voucha-public-document')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export const finalizeCachedOriginResponse = (
  originResponse: Response,
  input: {
    audience: CacheAudience
    cacheTagOverride?: string
    env: Env
    pathname: string
    target: RouteTarget
  },
): Response => {
  if (isInvalidWebDocumentResponse(originResponse, input.target, input.pathname)) {
    return edgeErrorResponse(502, 'Bad Gateway', 'BAD_GATEWAY')
  }
  const ttlSeconds = getCacheTtlSecondsForAudience(
    input.audience,
    input.pathname,
    WORKER_REQUEST_CONFIG,
  )
  const tagContext: CacheTagRouteContext = {
    isSitemap: input.target === 'sitemaps',
    isRss: RSS_ROUTE_RE.test(input.pathname),
    isStatic: WORKER_REQUEST_CONFIG.staticCachedPaths.has(input.pathname),
  }
  const tags = input.cacheTagOverride
    ? [input.cacheTagOverride]
    : [...deriveCacheTags(input.pathname, tagContext), LEGAL_REMOVAL_TAG]
  const response =
    input.target === 'web' ? prepareDocument(originResponse, input.env) : originResponse
  return finalizeEdgeCachedOriginResponse(response, {
    ttlSeconds,
    tags,
    internalVaryHeader: INTERNAL_CACHE_VARY_HEADER,
    safeVaryTokens: VOUCHA_SAFE_SHARED_CACHE_VARY_TOKENS,
    isValidOriginTag: input.cacheTagOverride ? undefined : isValidCacheTag,
  })
}
