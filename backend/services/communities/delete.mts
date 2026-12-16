import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { beginTransaction, registerPostCommitAction } from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { getCommunity } from './get.mts'
import { currentUserCanDeleteCommunity } from './authorization.mts'
import type { CommunityMember } from './types.mts'
import { enqueueCommunityMemberMetricInvalidationBestEffort } from './members/invalidate-user-metrics.mts'
import { enqueueRefreshTopHashtags } from '@queues/psql/enqueues'
import { recordPostPublicationChange } from '@services/post-publication'

export async function deleteCommunity(
  currentUser: PrivateUser,
  communityId: string,
  membership?: CommunityMember | null,
): Promise<void> {
  const community = await getCommunity(communityId)
  assert(community, 404, 'Community not found')
  assert(currentUserCanDeleteCommunity(currentUser, community, membership), 403, 'Forbidden')

  const changed = await conflictOnSerializationFailure(async () => {
    await using query = await beginTransaction({ serializable: true })
    const { rows } = await query<{ id: string }>(
      `/* deleteCommunity */
    UPDATE communities
    SET deleted_at = CURRENT_TIMESTAMP,
        deleted_by_id = $1
    WHERE id = $2
      AND deleted_at IS NULL
    RETURNING id`,
      [currentUser.id, communityId],
    )
    const result = rows.length > 0
    if (result) {
      await query(
        `/* deleteCommunity: release classifier slot */
        DELETE FROM community_classifier_slots WHERE community_id = $1`,
        [communityId],
      )
      registerPostCommitAction(query, () => invalidate.communities(communityId, community.slug))
      await recordPostPublicationChange(query, {
        scope: { type: 'community', communityId },
        reason: 'community_visibility_changed',
        impactedCommunityIds: [communityId],
        footprint: { priorCommunityId: communityId },
      })
    }

    await query.commit()
    return result
  }, 'Conflicting community change, please retry.')
  if (changed) await enqueueCommunityMemberMetricInvalidationBestEffort(communityId)
  void enqueueRefreshTopHashtags()
}
