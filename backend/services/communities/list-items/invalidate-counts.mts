import { registerPostCommitAction, type QueryOptions } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'

export async function invalidateCommunityListItemCounts(
  communityId: string,
  options?: QueryOptions,
): Promise<void> {
  const evict = async () => {
    await caches.community_list_item_counts.invalidateCacheGetByAny(communityId)
  }
  if (options?.query) registerPostCommitAction(options.query, evict)
  else await evict()
}
