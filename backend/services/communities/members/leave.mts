import { deleteCommunitySlot } from '../delete-community-slot.mts'
import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import type { LoadedCommunity } from '../load-with-viewer.mts'
import type { CommunityMemberRole } from '../types.mts'
import { invalidateCommunityMemberUserMetrics } from './invalidate-user-metrics.mts'
import { getActiveCommunityMembersForUsers } from './batch.mts'

const OWNERS_CANNOT_LEAVE =
  'Owners cannot leave a community. Transfer ownership first or delete the community.'

export async function leaveCommunity(
  currentUserId: string,
  { community, membership }: Pick<LoadedCommunity, 'community' | 'membership'>,
): Promise<void> {
  const communityId = community.id
  assert(!community.archived_at, 403, 'Community is archived')
  assert(membership, 404, 'You are not a member of this community')
  assert(membership.role !== 'owner', 422, OWNERS_CANNOT_LEAVE)

  // READ COMMITTED: the update guards itself, so unrelated changes cannot abort it.
  await using query = await beginTransaction()
  const options = { query }
  // The role filter keeps the last owner: it is checked against the row's latest version.
  const { rows } = await writeCommunityMembershipMutation<{ role: CommunityMemberRole }>(
    sql`/* leaveCommunity */
    UPDATE community_members
    SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${currentUserId}
    WHERE community_id = ${communityId}
      AND user_id = ${currentUserId}
      AND removed_at IS NULL
      AND role <> 'owner'
    RETURNING role
    `,
    { userIds: [currentUserId], communityIds: [communityId] },
    options,
  )
  const leftRole = rows[0]?.role
  if (!leftRole) {
    const current = (
      await getActiveCommunityMembersForUsers(communityId, [currentUserId], options)
    ).get(currentUserId)
    assert(current, 404, 'You are not a member of this community')
    assert(current.role !== 'owner', 422, OWNERS_CANNOT_LEAVE)
    throw createHttpError(409, 'Conflicting community change, please retry.')
  }
  if (leftRole === 'moderator') await deleteCommunitySlot(communityId, currentUserId, options)
  await query.commit()
  await invalidateCommunityMemberUserMetrics(currentUserId)
}
