import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { getPostByAny } from './get.mts'

export const getPostByAnyCached = caches.posts.cacheGetByAny(
  fillFromPrimary(id => getPostByAny(id)),
)
