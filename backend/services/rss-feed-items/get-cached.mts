import type { ViewUrl } from '@services/urls/types'
import type { ViewRssFeed } from '@voucha/types/entities/rss-feed'
import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { getRssFeedItemsByIdBatch } from './get-batch.mts'

// Embedded feeds in these rows are snapshots. Only entity-fetch returns them to readers.
export function getCachedItemRows(
  ids: string[],
  feeds?: Map<string, ViewRssFeed>,
  hosts?: Map<string, ViewUrl['hostname']>,
) {
  const read = caches.rss_feed_items.cacheGetByAnyBatch(
    fillFromPrimary(async (misses: string[]) => {
      const rows = await getRssFeedItemsByIdBatch(misses, {}, hosts)
      // Only primary reads can seed other caches. Never reuse a cached item's feed.
      for (const row of rows) {
        if (!row) continue
        feeds?.set(row.rss_feed.id, row.rss_feed)
        for (const source of row.rss_feed_sources ?? []) feeds?.set(source.id, source)
      }
      return rows
    }),
  )
  return read(ids)
}
