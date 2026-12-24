import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { deleteCommunitySlot } from '../delete-community-slot.mts'
import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { getActiveCommunityMembersForUsers } from './batch.mts'
import { enqueueOnCommunityAgentPromptsDeactivated } from '@queues/entity-listeners/enqueues'
import { enqueueSendCommunityRoleChangeEmail } from '@queues/emails/enqueues'
import type { Community, CommunityMemberRole } from '../types.mts'
import { recordModeratorAction } from '@services/moderator-actions'
import { getPrivateUserByAny } from '@services/users/get'
import type { PrivateUser } from '@services/users/types'
import { getSiteUrl } from '@modules/utils'
import {
  createCommunityLifecycleNotifications,
  enqueueCommunityLifecycleNotificationPush,
} from '@services/notifications'
import { invalidateCommunityMemberUserMetrics } from './invalidate-user-metrics.mts'
import { assertCommunityModeratorCapacity } from '../membership-limits.mts'
import { selectActiveBanIssuer } from '../bans/get.mts'

const ROLE_RANK: Record<CommunityMemberRole, number> = { member: 0, moderator: 1, owner: 2 }

export async function updateMemberRole(
  currentUserId: string,
  community: Community,
  targetUserId: string,
  role: CommunityMemberRole,
): Promise<{
  roleChangeEmailEnqueue: ReturnType<typeof enqueueSendCommunityRoleChangeEmail> | null
}> {
  assert(currentUserId !== targetUserId, 422, 'You cannot change your own role')
  const communityId = community.id
  assert(!community.archived_at, 403, 'Community is archived')

  const change = await conflictOnSerializationFailure(async () => {
    await using query = await beginTransaction({ serializable: role === 'member' })

    const options = { query }

    const members = await getActiveCommunityMembersForUsers(
      communityId,
      [currentUserId, targetUserId],
      options,
    )
    const currentMembership = members.get(currentUserId) ?? null
    assert(currentMembership?.role === 'owner', 403, 'Only owners can change member roles')

    const targetMembership = members.get(targetUserId) ?? null
    assert(targetMembership, 404, 'Target user is not a member of this community')
    assert(targetMembership.role !== 'owner', 422, 'Cannot change the role of another owner')
    if (targetMembership.role === 'member' && role !== 'member') {
      await assertCommunityModeratorCapacity(communityId, options)
    }

    const { rows } = await writeCommunityMembershipMutation<{
      banned: boolean
      updated_at: Date | null
    }>(
      sql`/* updateMemberRole */
      WITH ban AS MATERIALIZED (`.append(selectActiveBanIssuer(communityId, targetUserId))
        .append(sql`), changed AS (
        UPDATE community_members
        SET role = ${role}
        WHERE community_id = ${communityId}
          AND user_id = ${targetUserId}
          AND removed_at IS NULL
          AND role <> ${role}
          AND (${role}::community_member_roles = 'member' OR NOT EXISTS (SELECT 1 FROM ban))
        RETURNING updated_at
      )
      SELECT EXISTS (SELECT 1 FROM ban) AS banned, (SELECT updated_at FROM changed) AS updated_at
      `),
      { userIds: [targetUserId], communityIds: [communityId] },
      options,
    )
    // The ban's cleanup removes a moderator but never an owner, so both promotions are refused: one
    // would not last and the other would never be removed. Demotion stays. Ownership transfer does
    // not check bans.
    assert(role === 'member' || !rows[0]!.banned, 422, "Lift this user's ban before promoting them")

    const transition = rows[0]!.updated_at
    const changed = transition !== null
    if (changed && role === 'member') await deleteCommunitySlot(communityId, targetUserId, options)
    const [notificationInTransaction = null] = changed
      ? await createCommunityLifecycleNotifications(
          [
            {
              userId: targetUserId,
              communityId,
              kind: 'community_role_changed',
              eventKey: `community-role-change:${communityId}:${targetUserId}:${transition!.toISOString()}`,
              params: { from_role: targetMembership.role, to_role: role },
            },
          ],
          options,
        )
      : []
    await query.commit()
    return { changed, targetMembership, notificationInTransaction }
  }, 'Conflicting community change, please retry.')
  const shouldDeactivatePrompts = change.targetMembership.role === 'moderator' && role === 'member'
  const previousRole = change.targetMembership.role
  if (change.notificationInTransaction)
    await enqueueCommunityLifecycleNotificationPush([change.notificationInTransaction])

  let roleChangeEmailEnqueue: ReturnType<typeof enqueueSendCommunityRoleChangeEmail> | null = null
  // Only log when the role actually changed — PostgreSQL reports rowCount=1 even for no-ops
  if (change.changed && previousRole !== role) {
    const [, , targetUser] = await Promise.all([
      recordModeratorAction(currentUserId, {
        actionType: 'change_role',
        communityId,
        targetUserId,
        metadata: { role, previous_role: previousRole },
      }),
      invalidateCommunityMemberUserMetrics(targetUserId),
      getPrivateUserByAny(targetUserId),
    ])
    if (targetUser) {
      const direction: 'promoted' | 'demoted' =
        ROLE_RANK[role] > ROLE_RANK[previousRole] ? 'promoted' : 'demoted'
      roleChangeEmailEnqueue = enqueueRoleChangeEmail(targetUser, community, role, direction)
    }
  }

  // Free any agent prompt slots when demoting a moderator to a regular member
  if (shouldDeactivatePrompts) {
    await enqueueOnCommunityAgentPromptsDeactivated(currentUserId, targetUserId, communityId)
  }
  return { roleChangeEmailEnqueue }
}

function enqueueRoleChangeEmail(
  targetUser: PrivateUser,
  community: Pick<Community, 'name' | 'slug'>,
  role: CommunityMemberRole,
  direction: 'promoted' | 'demoted',
): ReturnType<typeof enqueueSendCommunityRoleChangeEmail> {
  return enqueueSendCommunityRoleChangeEmail(
    { userId: targetUser.id, uiLocale: targetUser.ui_locale ?? null },
    {
      communityName: community.name,
      communityUrl: getSiteUrl(`/communities/${community.slug}`),
      newRole: role,
      direction,
    },
  )
}
