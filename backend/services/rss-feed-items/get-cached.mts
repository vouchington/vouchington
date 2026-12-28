import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { getRssFeedItemsByIdBatch } from './get-batch.mts'

export const getRssFeedItemByIdCachedBatch = caches.rss_feed_items.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getRssFeedItemsByIdBatch(ids)),
)
