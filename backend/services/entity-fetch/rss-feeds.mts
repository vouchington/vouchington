import type { ViewHostname } from '@services/urls-hostnames/types'
import { RSS_FEEDS_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { refreshFeedReferences } from './feed-references.mts'
import { getRssFeedById } from '@services/rss-feeds/get'
import { getRssFeedsByIdBatch } from '@services/rss-feeds/get-batch'
import { searchRssFeedRefs, type SearchRssFeedsOptions } from '@services/rss-feeds/search'
import type { RssFeedSearchRow, ViewRssFeed } from '@services/rss-feeds/types'

// Do not import search-caches.mts here. It eagerly loads the other search domains.
// Import this prefix directly to avoid eagerly loading the other search domains.

export async function getRssFeedByIdCachedBatch(
  ids: string[],
  freshFeeds = new Map<string, ViewRssFeed>(),
  hosts = new Map<string, ViewHostname>(),
) {
  const getFeedRows = caches.rss_feeds.cacheGetByAnyBatch(
    fillFromPrimary(async (misses: string[]) => {
      const missing = misses.filter(id => !freshFeeds.has(id))
      const loaded = await getRssFeedsByIdBatch(missing, {}, { hosts })
      for (const feed of loaded) if (feed) freshFeeds.set(feed.id, feed)
      return misses.map(id => freshFeeds.get(id) ?? null)
    }),
  )
  return refreshFeedReferences(await getFeedRows(ids), hosts)
}

export async function getRssFeedByIdCached(id: string) {
  const hosts = new Map<string, ViewHostname>()
  const getFeedRow = caches.rss_feeds.cacheGetByAny(
    fillFromPrimary((key: string) => getRssFeedById(key, hosts)),
  )
  const [feed] = await refreshFeedReferences([await getFeedRow(id)], hosts)
  return feed ?? null
}

const searchRssFeedRefsCached = createSearchCache(RSS_FEEDS_ANON_CACHE, searchRssFeedRefs)

/**
 * Signed-out feed search. The shared entry holds only ids and the trending cursor score; the rows
 * come from the per-feed cache in one batch, so a saved edit shows as soon as it evicts them.
 */
export async function searchRssFeedsCached(
  options: SearchRssFeedsOptions,
): Promise<RssFeedSearchRow[]> {
  const refs = await searchRssFeedRefsCached(options)
  const feeds = await getRssFeedByIdCachedBatch(refs.map(ref => ref.id))
  return refs.flatMap(({ cursor_score }, index) => {
    const feed = feeds[index]
    if (!feed) return []
    return [cursor_score === undefined ? feed : { ...feed, cursor_score }]
  })
}
