import { mergeClientVary, parseSafeCacheVary } from '@vouchington/edge'
import type { EdgeExecutionContext } from './types.mts'

// A random, gateway-only value. Never use the request ID, a cookie, or a CSP nonce.
export const INTERNAL_FILL_PROBE = 'x-voucha-internal-fill-probe'
export const SHORT_PUBLIC_STATUSES = [301, 302, 307, 308, 404, 410]
export const CACHE_RESULT = 'x-voucha-cache-result'

export const INTERNAL_CACHE_VARY_HEADER = 'x-voucha-cache-vary'

// Request dimensions emitted by Vouchington origins that may be tunneled through Workers Cache.
export const VOUCHA_SAFE_SHARED_CACHE_VARY_TOKENS = [
  'Cookie',
  'Authorization',
  'Accept-Encoding',
  'Accept-Language',
  'RSC',
  'Next-Router-State-Tree',
  'Next-Router-Prefetch',
  'Next-Router-Segment-Prefetch',
  'Next-Url',
] as const

// Anonymous backend JSON stays publicly cacheable. The platform key partitions
// locale with ctx.props.lang and omits that property at the default locale, which
// a browser or other shared cache never sees. Accept-Language has to be on the
// outer Vary for that default entry too, or the cache reuses it for another locale.
export const ANONYMOUS_BACKEND_CLIENT_VARY = ['Cookie', 'Authorization', 'Accept-Language'] as const

export function restoreClientVary(response: Response, additions: readonly string[]): Response {
  const headers = new Headers(response.headers)
  const tunneledTokens =
    parseSafeCacheVary(
      headers.get(INTERNAL_CACHE_VARY_HEADER),
      VOUCHA_SAFE_SHARED_CACHE_VARY_TOKENS,
    ) ?? []
  headers.delete(INTERNAL_CACHE_VARY_HEADER)
  headers.delete(INTERNAL_FILL_PROBE)
  headers.delete(CACHE_RESULT)
  const vary = mergeClientVary(headers.get('vary'), [...tunneledTokens, ...additions])
  if (vary === null) headers.delete('vary')
  else headers.set('vary', vary)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

export function cacheResult(response: Response, probe: string) {
  if (
    (response.status !== 200 && !SHORT_PUBLIC_STATUSES.includes(response.status)) ||
    !response.headers.get('cache-control')?.startsWith('public,')
  )
    return 'REJECTED'
  const fill = response.headers.get(INTERNAL_FILL_PROBE)
  if (!fill) return 'UNKNOWN'
  return fill === probe ? 'MISS' : 'HIT'
}

// Validate after lookup so the shared entry is always the full representation.
export function conditionalLocalizationResponse(
  response: Response,
  ifNoneMatch: string | null | undefined,
  context: EdgeExecutionContext,
) {
  if (response.status !== 200 || !ifNoneMatch) return response
  const etag = response.headers.get('etag')?.replace(/^W\//, '')
  if (!etag || !ifNoneMatch.split(',').some(tag => tag.trim().replace(/^W\//, '') === etag))
    return response
  discardBody(response, context)
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  return new Response(null, { status: 304, headers })
}

// Release the unused stream without holding up the client or waiting on another reader.
export function discardBody(response: Response, context: EdgeExecutionContext) {
  if (response.body) context.waitUntil(response.body.cancel().catch(() => undefined))
}

export function forClientMethod(
  response: Response,
  { method, context }: { method: string; context: EdgeExecutionContext },
): Response {
  if (method !== 'HEAD') return response
  discardBody(response, context)
  const { status, statusText, headers } = response
  return new Response(null, { status, statusText, headers })
}
