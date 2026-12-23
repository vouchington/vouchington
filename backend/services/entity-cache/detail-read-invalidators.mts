import { deleteFromCachesInChunks, wrap } from './cache-deletion.mts'
import { caches } from './caches.mts'

/** Evictions for the single-entity read entries, spread into `invalidate`. */
export const detailReadInvalidators = {
  fediverse_instances: wrap(async (...topicIds: string[]) => {
    await deleteFromCachesInChunks([{ cache: caches.fediverse_instances, keys: topicIds }])
  }),
}
