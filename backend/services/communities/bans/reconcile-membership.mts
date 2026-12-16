import { writeCommunityMembershipMutation } from '../members/write-membership.mts'
import sql from 'sql-template-strings'
import { invalidateCommunityMemberUserMetrics } from '../members/invalidate-user-metrics.mts'
import { selectActiveBanIssuer } from './get.mts'

// Run after either a ban or an admission commits. The later committer's check can see both
// rows. The active membership index limits the update to one row, including on repeat calls.
export async function reconcileBannedCommunityMembership(
  communityId: string,
  userId: string,
): Promise<void> {
  const { rowCount } = await writeCommunityMembershipMutation(
    sql`/* reconcileBannedCommunityMembership */
    UPDATE community_members member
    SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ban.banned_by_id
    FROM (`.append(selectActiveBanIssuer(communityId, userId)).append(sql`) ban
    WHERE member.community_id = ${communityId}
      AND member.user_id = ${userId}
      AND member.removed_at IS NULL
      AND member.role = 'member'
    RETURNING member.id
    `),
    rows =>
      rows.length
        ? { userIds: [userId], communityIds: [communityId] }
        : { userIds: [], communityIds: [] },
  )
  if (rowCount) await invalidateCommunityMemberUserMetrics(userId)
}
