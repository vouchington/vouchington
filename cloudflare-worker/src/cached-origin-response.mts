import { LEGAL_REMOVAL_TAG } from '@ts-shared/cache/cache-tags'
import { isValidCacheTag } from '@vouchington/utils/cache-tags'
import {
  edgeErrorResponse,
  NO_STORE_HEADERS,
  withHeaders,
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

const SHORT_PUBLIC_STATUSES = [301, 302, 307, 308, 404, 410]

export const finalizeCachedOriginResponse = async (
  originResponse: Response,
  input: {
    audience: CacheAudience
    cacheTagOverride?: string
    env: Env
    pathname: string
    target: RouteTarget
  },
): Promise<Response> => {
  if (isInvalidWebDocumentResponse(originResponse, input.target, input.pathname)) {
    return edgeErrorResponse(502, 'Bad Gateway', 'BAD_GATEWAY')
  }
  const shortLived = SHORT_PUBLIC_STATUSES.includes(originResponse.status)
  const html = input.target === 'web' && isHtmlResponse(originResponse)
  if (
    html &&
    ((originResponse.status !== 200 && !shortLived) ||
      !isCachePlaceholderNonceValid(input.env.CACHE_PLACEHOLDER_NONCE) ||
      !originResponse.headers
        .get('cache-control')
        ?.split(',')
        .some(value => value.trim().toLowerCase() === 'public'))
  ) {
    return withHeaders(originResponse, NO_STORE_HEADERS)
  }
  const ttlSeconds = shortLived
    ? 30
    : getCacheTtlSecondsForAudience(input.audience, input.pathname, WORKER_REQUEST_CONFIG)
  return finalizeEdgeCachedOriginResponse(originResponse, {
    additionalPublicStatuses: SHORT_PUBLIC_STATUSES,
    cacheControl:
      shortLived || (html && input.audience === 'anon')
        ? { staleWhileRevalidateFactor: 0, staleIfErrorSeconds: 0 }
        : RSS_ROUTE_RE.test(input.pathname)
          ? // A WebSub hub fetches once after a ping. A stale copy would hide the change from it.
            { staleWhileRevalidateFactor: 0 }
          : undefined,
    ttlSeconds,
    // Any other tag comes from the origin, which knows what the response shows.
    tags: [input.cacheTagOverride ?? LEGAL_REMOVAL_TAG],
    internalVaryHeader: INTERNAL_CACHE_VARY_HEADER,
    safeVaryTokens: VOUCHA_SAFE_SHARED_CACHE_VARY_TOKENS,
    isValidOriginTag: input.cacheTagOverride ? undefined : isValidCacheTag,
  })
}
