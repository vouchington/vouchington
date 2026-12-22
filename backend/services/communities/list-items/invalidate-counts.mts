import { registerPostCommitAction, type QueryOptions } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'

export async function invalidateCommunityListItemCounts(
  communityId: string,
  options?: QueryOptions,
): Promise<void> {
  const evict = () => invalidate.community_list_item_counts(communityId)
  if (options?.query) registerPostCommitAction(options.query, evict)
  else await evict()
}
