import { DEFAULT_NO_VARY_SEARCH_PARAM_NAMES, normalizeCacheUrl } from '@vouchington/edge'

// Normalize URL params so marketing-only differences share one cache entry.
export const getCacheDispatchUrl = (url: URL): URL =>
  new URL(
    normalizeCacheUrl(url.toString(), {
      stripParams: [...DEFAULT_NO_VARY_SEARCH_PARAM_NAMES, '_rsc'],
    }),
  )
