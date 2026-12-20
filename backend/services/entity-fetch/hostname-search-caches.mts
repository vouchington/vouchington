import { createSearchCache } from '@services/entity-cache/search-cache'
import { searchUrls, type SearchUrlsOptions } from '@services/urls/search'
import { searchRssFeeds } from '@services/rss-feeds/search'
import type { PrivateUser } from '@services/users/types'
import { searchRssFeedsCached } from './rss-feeds.mts'
import { getTopUrlsByHostnameIds } from '@services/urls-hostnames/top-urls'

const searchUrlsCached = createSearchCache('hostname_urls_anon', (options: SearchUrlsOptions) =>
  searchUrls(options),
)

export const getTopUrlsByHostnameIdsCached = createSearchCache(
  'hostname_top_urls_anon',
  ({ hostnameIds }: { hostnameIds: string[] }) => getTopUrlsByHostnameIds(hostnameIds),
)

export function searchHostnameUrls(currentUser: PrivateUser | null, hostnameId: string) {
  return (currentUser ? searchUrls : searchUrlsCached)({
    hostnameId,
    limit: 25,
    excludeBlockedHostnames: true,
  }).then(result => result.results)
}

export function searchHostnameRssFeeds(currentUser: PrivateUser | null, topicId: string) {
  return (currentUser ? searchRssFeeds : searchRssFeedsCached)({
    topic_id: topicId,
    is_enabled: null,
    limit: 25,
  })
}
