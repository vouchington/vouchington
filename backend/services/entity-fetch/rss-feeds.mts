import { RSS_FEEDS_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { refreshFeedReferences } from './feed-references.mts'
import { getRssFeedById } from '@services/rss-feeds/get'
import { getRssFeedsByIdBatch } from '@services/rss-feeds/get-batch'
import { searchRssFeedRefs, type SearchRssFeedsOptions } from '@services/rss-feeds/search'
import type { RssFeedSearchRow } from '@services/rss-feeds/types'

// Do not import search-caches.mts here. It eagerly loads the other search domains.
// Import this prefix directly to avoid eagerly loading the other search domains.

const getFeedRow = caches.rss_feeds.cacheGetByAny(fillFromPrimary(getRssFeedById))
const getFeedRows = caches.rss_feeds.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getRssFeedsByIdBatch(ids)),
)
export async function getRssFeedByIdCachedBatch(ids: string[]) {
  return refreshFeedReferences(await getFeedRows(ids))
}

export async function getRssFeedByIdCached(id: string) {
  const [feed] = await refreshFeedReferences([await getFeedRow(id)])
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
