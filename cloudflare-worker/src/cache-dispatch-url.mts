import { RSS_FEED_PARAMS } from '@ts-shared/cache/rss-feed-params'
import { PUBLIC_QUERY_PARAMS } from '@ts-shared/cache/public-query-params'
import { RSS_ROUTE_RE } from './routing.mts'

const NO_PARAMS = new Set<string>()

const RSS_PARAMS_BY_PATH = new Map<string, ReadonlySet<string>>(
  Object.entries(RSS_FEED_PARAMS).map(([path, names]) => [path, new Set<string>(names)]),
)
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

const getKnownParams = (pathname: string): ReadonlySet<string> => {
  if (RSS_ROUTE_RE.test(pathname)) {
    return (
      RSS_PARAMS_BY_PATH.get(decodePath(pathname).toLowerCase().replace(/\/$/, '')) ?? NO_PARAMS
    )
  }
  return FIXED_DOCUMENT_PATHS.has(pathname) || pathname.startsWith(OAUTH_PROTECTED_RESOURCE_PREFIX)
    ? NO_PARAMS
    : PUBLIC_QUERY_PARAMS
}

// Normalize URL params so differences the response ignores share one cache entry.
export const getCacheDispatchUrl = (url: URL): URL => {
  const knownParams = getKnownParams(url.pathname)
  const dispatch = new URL(url)
  dispatch.search = ''
  for (const [name, value] of url.searchParams) {
    if (knownParams.has(name)) dispatch.searchParams.append(name, value)
  }
  dispatch.searchParams.sort()
  return dispatch
}
