import { deleteFromCachesInChunks, wrap } from './cache-deletion.mts'
import { caches } from './caches.mts'

/** Evictions for the single-entity read entries, spread into `invalidate`. */
export const detailReadInvalidators = {
  post_metrics_by_id: wrap(async (ids: readonly string[]) => {
    await deleteFromCachesInChunks([{ cache: caches.post_metrics, keys: [...new Set(ids)] }])
  }),
  fediverse_instances: wrap(async (...topicIds: string[]) => {
    await deleteFromCachesInChunks([{ cache: caches.fediverse_instances, keys: topicIds }])
  }),
}
