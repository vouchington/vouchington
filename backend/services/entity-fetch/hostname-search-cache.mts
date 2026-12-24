import { URL_HOSTNAMES_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { searchUrlHostnames, type SearchUrlHostnamesOptions } from '@services/urls-hostnames/search'
import { getUrlHostnameByAnyCachedBatch } from '@services/urls-hostnames/get-cached'
import type { ViewHostname } from '@services/urls-hostnames/types'

const searchHostnameIdsCached = createSearchCache(
  URL_HOSTNAMES_ANON_CACHE,
  async (options: SearchUrlHostnamesOptions) => {
    const { results, page_info } = await searchUrlHostnames(options)
    return { ids: results.map(hostname => hostname.id), page_info }
  },
)

/** Signed-out hostname search: cached ids, current rows from the hostname cache in one batch. */
export async function searchUrlHostnamesCached(options: SearchUrlHostnamesOptions) {
  const { ids, page_info } = await searchHostnameIdsCached(options)
  const hostnames = await getUrlHostnameByAnyCachedBatch(ids)
  return { results: hostnames.filter(hostname => hostname != null) as ViewHostname[], page_info }
}
