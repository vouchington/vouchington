// Direct file imports: entity-fetch and the URL readers both import this module.
import { withPrimaryReads } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { getUrlHostnameByAny } from './get.mts'
import { getUrlHostnamesByAnyBatch } from './get-batch.mts'

// Misses fill from the primary: a lagging replica would re-cache the row a write just evicted.
export const getUrlHostnameByAnyCached = caches.url_hostnames.cacheGetByAny(
  (idOrHostname: string) => withPrimaryReads(() => getUrlHostnameByAny(idOrHostname)),
)
export const getUrlHostnameByAnyCachedBatch = caches.url_hostnames.cacheGetByAnyBatch(
  (idsOrHostnames: string[]) => withPrimaryReads(() => getUrlHostnamesByAnyBatch(idsOrHostnames)),
)
