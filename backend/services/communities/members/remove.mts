import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { deleteCommunitySlot } from '../delete-community-slot.mts'
import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import createHttpError from 'http-errors'
import { getActiveCommunityMembersForUsers } from './batch.mts'
import type { Community, CommunityMemberRole } from '../types.mts'
import type { QueryOptions } from '@data-stores/psql/types'
import { enqueueOnCommunityAgentPromptsDeactivated } from '@queues/entity-listeners/enqueues'
import { recordModeratorAction } from '@services/moderator-actions'
import { invalidateCommunityMemberUserMetrics } from './invalidate-user-metrics.mts'

const CONFLICT_MESSAGE = 'Conflicting community change, please retry.'

export async function removeMember(
  currentUserId: string,
  community: Community,
  targetUserId: string,
): Promise<void> {
  assert(currentUserId !== targetUserId, 422, 'Use leaveCommunity to remove yourself')
  const communityId = community.id
  assert(!community.archived_at, 403, 'Community is archived')
  const removal = { communityId, currentUserId, targetUserId }

  const removedRole = await conflictOnSerializationFailure(
    async () =>
      (await removeActiveMember(removal, false)) ?? (await removeActiveMember(removal, true)),
    CONFLICT_MESSAGE,
  )

  await Promise.all([
    recordModeratorAction(currentUserId, {
      actionType: 'remove_member',
      communityId,
      targetUserId,
    }),
    invalidateCommunityMemberUserMetrics(targetUserId),
  ])

  // Free any agent prompt slots when removing an owner or moderator
  if (removedRole !== 'member') {
    await enqueueOnCommunityAgentPromptsDeactivated(currentUserId, targetUserId, communityId)
  }
}

type Removal = { communityId: string; currentUserId: string; targetUserId: string }

/**
 * Returns the role the removed member held, or null when an owner has to be removed again under
 * SERIALIZABLE.
 *
 * Every other removal runs at READ COMMITTED, so unrelated changes cannot abort it, and the update
 * carries its own guards. Removing an owner stays SERIALIZABLE: two owners removing each other
 * would otherwise leave the community with none.
 */
async function removeActiveMember(
  removal: Removal,
  serializable: boolean,
): Promise<CommunityMemberRole | null> {
  const { communityId, currentUserId, targetUserId } = removal
  await using query = await beginTransaction({ serializable })
  const options = { query }

  const target = await assertMayRemove(removal, options)
  if (target.role === 'owner' && !serializable) return null

  // At READ COMMITTED the role filter guards against a promotion, checked against the target's
  // latest version, and a caller whose removal or demotion commits before this statement is refused;
  // one in flight may not be. Removing an owner runs SERIALIZABLE, which checks the caller against
  // the snapshot of the read above: one who has since been removed, or has handed ownership over,
  // may still succeed, and the community keeps an owner.
  const { rows } = await writeCommunityMembershipMutation<{ role: CommunityMemberRole }>(
    sql`/* removeMember */
    UPDATE community_members AS target
    SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${currentUserId}
    WHERE target.community_id = ${communityId}
      AND target.user_id = ${targetUserId}
      AND target.removed_at IS NULL
      AND (${serializable}::boolean OR target.role <> 'owner')
      AND EXISTS (
        SELECT 1 FROM community_members actor
        WHERE actor.community_id = ${communityId}
          AND actor.user_id = ${currentUserId}
          AND actor.removed_at IS NULL
          AND (actor.role = 'owner' OR (actor.role = 'moderator' AND target.role = 'member'))
      )
    RETURNING target.role
    `,
    { userIds: [targetUserId], communityIds: [communityId] },
    options,
  )
  const removedRole = rows[0]?.role
  if (!removedRole) {
    // Name the change that stopped the update. If none refuses the caller, they can try again.
    await assertMayRemove(removal, options)
    throw createHttpError(409, CONFLICT_MESSAGE)
  }

  if (removedRole !== 'member') await deleteCommunitySlot(communityId, targetUserId, options)
  await query.commit()
  return removedRole
}

async function assertMayRemove(
  { communityId, currentUserId, targetUserId }: Removal,
  options: QueryOptions,
) {
  const members = await getActiveCommunityMembersForUsers(
    communityId,
    [currentUserId, targetUserId],
    options,
  )
  const currentMembership = members.get(currentUserId) ?? null
  assert(currentMembership, 403, 'Forbidden')
  assert(
    currentMembership.role === 'owner' || currentMembership.role === 'moderator',
    403,
    'Forbidden',
  )

  const targetMembership = members.get(targetUserId) ?? null
  assert(targetMembership, 404, 'Target user is not a member of this community')

  // Owners can remove anyone, moderators can only remove regular members
  if (currentMembership.role === 'moderator') {
    assert(targetMembership.role === 'member', 403, 'Moderators can only remove regular members')
  }
  return targetMembership
}
