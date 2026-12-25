import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { searchUrls, type SearchUrlsOptions } from '@services/urls/search'
import { searchRssFeeds } from '@services/rss-feeds/search'
import type { PrivateUser } from '@services/users/types'
import { searchRssFeedsCached } from './rss-feeds.mts'
import { getUrlsByIdCachedBatch } from './get.mts'
import type { ViewUrl } from '@services/urls/types'
import type { ViewHostname } from '@services/urls-hostnames/types'
import { getTopUrlsByHostnameIds } from '@services/urls-hostnames/top-urls'

const searchUrlIdsCached = createSearchCache(
  'hostname_urls_anon',
  async (options: SearchUrlsOptions) => (await searchUrls(options)).results.map(url => url.id),
)

async function searchCachedHostnameUrls(
  options: SearchUrlsOptions,
  hostname: ViewHostname,
): Promise<ViewUrl[]> {
  const urls = await getUrlsByIdCachedBatch(await searchUrlIdsCached(options), [hostname])
  return urls.filter(url => url != null) as ViewUrl[]
}

export const getTopUrlsByHostnameIdsCached = createSearchCache(
  'hostname_top_urls_anon',
  fillFromPrimary(({ hostnameIds }: { hostnameIds: string[] }) =>
    getTopUrlsByHostnameIds(hostnameIds),
  ),
)

export function searchHostnameUrls(currentUser: PrivateUser | null, hostname: ViewHostname) {
  const options = { hostnameId: hostname.id, limit: 25, excludeBlockedHostnames: true }
  if (currentUser) return searchUrls(options).then(result => result.results)
  // A signed-out reader never reaches a blocked hostname's page, so the rows need no second filter.
  return searchCachedHostnameUrls(options, hostname)
}

export function searchHostnameRssFeeds(currentUser: PrivateUser | null, topicId: string) {
  return (currentUser ? searchRssFeeds : searchRssFeedsCached)({
    topic_id: topicId,
    is_enabled: null,
    limit: 25,
  })
}
