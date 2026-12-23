import { DEFAULT_NO_VARY_SEARCH_PARAM_NAMES, normalizeCacheUrl } from '@vouchington/edge'
import { RSS_ROUTE_RE } from './routing.mts'

const NO_PARAMS: readonly string[] = []

/** Every parameter the backend RSS handlers read. One missing here never reaches them. */
const RSS_PARAMS_BY_PATH: ReadonlyMap<string, readonly string[]> = new Map([
  ['/rss/news', ['apikey', 'category_topic', 'sources', 'topics']],
  ['/rss/posts', ['after', 'apikey', 'post_type', 'topics', 'user']],
])
const NODEINFO_PATHS = new Set(['/.well-known/nodeinfo', '/nodeinfo/2.0'])

/** The parameters a route reads, or null when the route does not have a fixed list. */
const getKnownParams = (
  pathname: string,
  staticCachedPaths: ReadonlySet<string>,
): readonly string[] | null => {
  if (RSS_ROUTE_RE.test(pathname)) {
    return RSS_PARAMS_BY_PATH.get(pathname.toLowerCase().replace(/\/$/, '')) ?? NO_PARAMS
  }
  return staticCachedPaths.has(pathname) || NODEINFO_PATHS.has(pathname) ? NO_PARAMS : null
}

// Normalize URL params so differences the response ignores share one cache entry.
export const getCacheDispatchUrl = (url: URL, staticCachedPaths: ReadonlySet<string>): URL => {
  const knownParams = getKnownParams(url.pathname, staticCachedPaths)
  const stripParams = knownParams
    ? [...url.searchParams.keys()].filter(name => !knownParams.includes(name))
    : [...DEFAULT_NO_VARY_SEARCH_PARAM_NAMES, '_rsc']
  return new URL(normalizeCacheUrl(url.toString(), { stripParams }))
}
