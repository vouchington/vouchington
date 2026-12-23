import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { fetchListById } from './lists.mts'

// Every writer of a list row evicts its entry, and a miss reads the primary so a lagging replica
// cannot refill it.
const readList = caches.user_lists.cacheGetByAny(async (listId: string) =>
  fetchListById(write, listId),
)

/**
 * The live list for a read route, from the shared entry. The entry is the same for every viewer and
 * may hold a private list, so the caller runs `currentUserCanViewList` on every request. Writes use
 * `getListForWrite`.
 */
export async function getListCached(listId: string) {
  return readList(listId.toLowerCase())
}
