import { caches } from '@services/entity-cache/caches'
import { getPublicUsersByAnyBatch } from './get-public-batch.mts'

export const getUserPublicByAnyCachedBatch = caches.users_public.cacheGetByAnyBatch(identifiers =>
  getPublicUsersByAnyBatch(identifiers, { readOnly: false }),
)
