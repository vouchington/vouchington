import { RSS_FEEDS_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { getRssFeedById } from '@services/rss-feeds/get'
import { getRssFeedsByIdBatch } from '@services/rss-feeds/get-batch'
import { searchRssFeeds, type SearchRssFeedsOptions } from '@services/rss-feeds/search'
import type { RssFeedSearchRow } from '@services/rss-feeds/types'

// Do not import search-caches.mts here. It eagerly loads the other search domains.
// Import this prefix directly to avoid eagerly loading the other search domains.

export const getRssFeedByIdCached = caches.rss_feeds.cacheGetByAny(fillFromPrimary(getRssFeedById))
export const getRssFeedByIdCachedBatch = caches.rss_feeds.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getRssFeedsByIdBatch(ids)),
)
const searchRssFeedRefsCached = createSearchCache(
  RSS_FEEDS_ANON_CACHE,
  async (options: SearchRssFeedsOptions) =>
    (await searchRssFeeds(options)).map(({ id, cursor_score }) => ({ id, cursor_score })),
)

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
