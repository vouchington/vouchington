import { URL_HOSTNAMES_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { createSearchCache } from '@services/entity-cache/search-cache'
import {
  searchUrlHostnameIds,
  type SearchUrlHostnamesOptions,
} from '@services/urls-hostnames/search'
import { getUrlHostnameByAnyCachedBatch } from '@services/urls-hostnames/get-cached'
import type { ViewHostname } from '@services/urls-hostnames/types'

const searchHostnameIdsCached = createSearchCache(URL_HOSTNAMES_ANON_CACHE, searchUrlHostnameIds)

/** Signed-out hostname search: cached ids, current rows from the hostname cache in one batch. */
export async function searchUrlHostnamesCached(options: SearchUrlHostnamesOptions) {
  const { ids, page_info } = await searchHostnameIdsCached(options)
  const hostnames = await getUrlHostnameByAnyCachedBatch(ids)
  return { results: hostnames.filter(hostname => hostname != null) as ViewHostname[], page_info }
}
