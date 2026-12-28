import { caches } from '@services/entity-cache/caches'
import { getPublicUsersByAnyBatch } from './get-public-batch.mts'
import { getPublicUserByAny } from './get.mts'

// User writes evict these entries. A lagging replica could refill them with the previous profile.
export const getUserPublicByAnyCached = caches.users_public.cacheGetByAny(identifier =>
  getPublicUserByAny(identifier, { readOnly: false }),
)

export const getUserPublicByAnyCachedBatch = caches.users_public.cacheGetByAnyBatch(identifiers =>
  getPublicUsersByAnyBatch(identifiers, { readOnly: false }),
)
