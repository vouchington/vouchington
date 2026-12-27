import type { TransactionQuery } from '@data-stores/psql'
import { recordPostPublicationChange } from '@services/post-publication'

export function recordPostClearancePublicationChange(
  query: TransactionQuery,
  postId: string,
  {
    community_id: communityId,
    root_post_id: rootId,
  }: {
    community_id: string | null
    root_post_id: string | null
  },
) {
  return recordPostPublicationChange(query, {
    scope: { type: 'post', postId },
    reason: 'post_clearance_changed',
    impactedCommunityIds: communityId ? [communityId] : undefined,
    footprint: { priorCommunityId: communityId ?? undefined, priorRootId: rootId ?? undefined },
  })
}
