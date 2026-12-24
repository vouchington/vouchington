import { deleteCommunitySlot } from '../delete-community-slot.mts'
import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import type { QueryOptions } from '@data-stores/psql/types'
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

  const change = await changeRole({ communityId, currentUserId, targetUserId, role })
  const shouldDeactivatePrompts = change.previousRole === 'moderator' && role === 'member'
  const { previousRole } = change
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

type RoleChange = {
  communityId: string
  currentUserId: string
  targetUserId: string
  role: CommunityMemberRole
}

/**
 * READ COMMITTED: the update carries its own guards, so unrelated changes cannot abort it. It never
 * changes an owner's role, so it cannot leave a community without one.
 */
async function changeRole(change: RoleChange) {
  const { communityId, currentUserId, targetUserId, role } = change
  await using query = await beginTransaction()
  const options = { query }

  const targetMembership = await assertMayChangeRole(change, options)
  if (targetMembership.role === 'member' && role !== 'member') {
    await assertCommunityModeratorCapacity(communityId, options)
  }

  // A caller who stops being an owner before this statement is refused; a change in flight may not
  // be. old.role is the role this statement replaced, which the read above may not have seen.
  const { rows } = await writeCommunityMembershipMutation<{
    banned: boolean
    updated_at: Date | null
    previous_role: CommunityMemberRole | null
  }>(
    sql`/* updateMemberRole */
    WITH ban AS MATERIALIZED (`.append(selectActiveBanIssuer(communityId, targetUserId))
      .append(sql`), changed AS (
      UPDATE community_members AS target
      SET role = ${role}
      WHERE target.community_id = ${communityId}
        AND target.user_id = ${targetUserId}
        AND target.removed_at IS NULL
        AND target.role <> ${role}
        AND target.role <> 'owner'
        AND EXISTS (
          SELECT 1 FROM community_members actor
          WHERE actor.community_id = ${communityId}
            AND actor.user_id = ${currentUserId}
            AND actor.removed_at IS NULL
            AND actor.role = 'owner'
        )
        AND (${role}::community_member_roles = 'member' OR NOT EXISTS (SELECT 1 FROM ban))
      RETURNING new.updated_at, old.role AS previous_role
    )
    SELECT EXISTS (SELECT 1 FROM ban) AS banned,
      (SELECT updated_at FROM changed) AS updated_at,
      (SELECT previous_role FROM changed) AS previous_role
    `),
    { userIds: [targetUserId], communityIds: [communityId] },
    options,
  )
  const { banned, updated_at: transition, previous_role: replacedRole } = rows[0]!
  // The ban's cleanup removes a moderator but never an owner, so both promotions are refused: one
  // would not last and the other would never be removed. Demotion stays. Ownership transfer does
  // not check bans.
  assert(role === 'member' || !banned, 422, "Lift this user's ban before promoting them")
  if (!transition && targetMembership.role !== role) {
    // Name the change that stopped the update. If none refuses the caller, they can try again.
    const current = await assertMayChangeRole(change, options)
    if (current.role !== role) {
      throw createHttpError(409, 'Conflicting community change, please retry.')
    }
  }

  const changed = transition !== null
  const previousRole = replacedRole ?? targetMembership.role
  if (changed && role === 'member') await deleteCommunitySlot(communityId, targetUserId, options)
  const [notificationInTransaction = null] = changed
    ? await createCommunityLifecycleNotifications(
        [
          {
            userId: targetUserId,
            communityId,
            kind: 'community_role_changed',
            eventKey: `community-role-change:${communityId}:${targetUserId}:${transition.toISOString()}`,
            params: { from_role: previousRole, to_role: role },
          },
        ],
        options,
      )
    : []
  await query.commit()
  return { changed, previousRole, notificationInTransaction }
}

async function assertMayChangeRole(
  { communityId, currentUserId, targetUserId }: RoleChange,
  options: QueryOptions,
) {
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
  return targetMembership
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
