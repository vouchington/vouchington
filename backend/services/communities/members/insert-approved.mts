import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { deletePendingInvitesForMember } from '../invites/delete-pending-for-member.mts'
import { assertCommunityMembershipCapacity } from '../membership-limits.mts'
import { communityBannedError, selectActiveBanIssuer } from '../bans/get.mts'

export async function insertApprovedCommunityMember(
  communityId: string,
  userId: string,
  approvedById: string,
  options: QueryOptions,
): Promise<void> {
  await assertCommunityMembershipCapacity(userId, communityId, options)
  const {
    rows: [result],
  } = await writeCommunityMembershipMutation<{ banned: boolean }>(
    sql`/* insertApprovedCommunityMember */
    WITH ban AS MATERIALIZED (`.append(selectActiveBanIssuer(communityId, userId))
      .append(sql`), added AS (
      INSERT INTO community_members (community_id, user_id, role, approved_by_id)
      SELECT ${communityId}, ${userId}, 'member', ${approvedById}
      WHERE NOT EXISTS (SELECT 1 FROM ban)
      ON CONFLICT (community_id, user_id) WHERE removed_at IS NULL DO NOTHING
      RETURNING community_id, user_id
    ), reconciliation AS (
      INSERT INTO community_ban_reconciliations (community_id, user_id)
      SELECT community_id, user_id FROM added
    )
    SELECT EXISTS (SELECT 1 FROM ban) AS banned
  `),
    { userIds: [userId], communityIds: [communityId] },
    options,
  )
  if (result?.banned) throw communityBannedError()
  return deletePendingInvitesForMember(communityId, userId, options)
}
