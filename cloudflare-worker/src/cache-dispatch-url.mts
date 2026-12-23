import { DEFAULT_NO_VARY_SEARCH_PARAM_NAMES, normalizeCacheUrl } from '@vouchington/edge'
import { RSS_ROUTE_RE } from './routing.mts'

const NO_PARAMS: readonly string[] = []

/** Every parameter the backend RSS handlers read. One missing here never reaches them. */
const RSS_PARAMS_BY_PATH: ReadonlyMap<string, readonly string[]> = new Map([
  ['/rss/news', ['apikey', 'category_topic', 'sources', 'topics']],
  ['/rss/posts', ['after', 'apikey', 'post_type', 'topics', 'user']],
])
/** Documents that read no parameter. The Worker answers robots.txt, llms.txt and its own files inline. */
const FIXED_DOCUMENT_PATHS = new Set([
  '/.well-known/nodeinfo',
  '/.well-known/oauth-authorization-server',
  '/client-metadata.json',
  '/favicon.ico',
  '/nodeinfo/2.0',
])
/** One fixed document per MCP resource. */
const OAUTH_PROTECTED_RESOURCE_PREFIX = '/.well-known/oauth-protected-resource/'

/** The backend router decodes the path before it matches, so `/rss/%6eews` is `/rss/news`. */
const decodePath = (pathname: string): string => {
  try {
    return decodeURI(pathname)
  } catch {
    // The backend answers a malformed path with an error, whatever its parameters.
    return pathname
  }
}

/** The parameters a route reads, or null when the route does not have a fixed list. */
const getKnownParams = (pathname: string): readonly string[] | null => {
  if (RSS_ROUTE_RE.test(pathname)) {
    return (
      RSS_PARAMS_BY_PATH.get(decodePath(pathname).toLowerCase().replace(/\/$/, '')) ?? NO_PARAMS
    )
  }
  return FIXED_DOCUMENT_PATHS.has(pathname) || pathname.startsWith(OAUTH_PROTECTED_RESOURCE_PREFIX)
    ? NO_PARAMS
    : null
}

// Normalize URL params so differences the response ignores share one cache entry.
export const getCacheDispatchUrl = (url: URL): URL => {
  const knownParams = getKnownParams(url.pathname)
  const stripParams = knownParams
    ? [...url.searchParams.keys()].filter(name => !knownParams.includes(name))
    : [...DEFAULT_NO_VARY_SEARCH_PARAM_NAMES, '_rsc']
  return new URL(normalizeCacheUrl(url.toString(), { stripParams }))
}
