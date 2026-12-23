import { conflictOnSerializationFailure } from '@modules/utils/serialization-conflict'
import { deleteCommunitySlot } from '../delete-community-slot.mts'
import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { isAdminUser } from '@services/users/authorization'
import { getPublicUserByAny } from '@services/users/get'
import {
  getActiveCommunityMembersForUsers,
  getActiveCommunityMembersById,
} from '../members/batch.mts'
import { enqueueOnCommunityAgentPromptsDeactivated } from '@queues/entity-listeners/enqueues'
import onError from '@modules/on-error'
import type { PrivateUser } from '@services/users/types'
import type { CommunityBan, CommunityMemberRole } from '../types.mts'
import { recordModeratorAction } from '@services/moderator-actions'
import {
  findOpenCaseForEntity,
  insertResolvedUserCase,
  maybeResolveCase,
} from '@services/moderation-cases'
import { invalidateCommunityMemberUserMetrics } from '../members/invalidate-user-metrics.mts'
import { recordCommunityBanReconciliation } from './reconcile-membership.mts'
import { enqueueCommunityBanReconciliation } from '@queues/community-ban-reconciliation/enqueues'

export async function banUserFromCommunity(
  currentUser: PrivateUser,
  communityId: string,
  targetUserId: string,
  opts?: { reason?: string; expiresAt?: Date; bypassCommunityMemberCheck?: boolean },
): Promise<CommunityBan> {
  assert(currentUser.id !== targetUserId, 422, 'You cannot ban yourself')
  const isAdmin = isAdminUser(currentUser) || (opts?.bypassCommunityMemberCheck ?? false)
  const userIds = isAdmin ? [targetUserId] : [currentUser.id, targetUserId]
  // Only use the replica to locate candidate keys. Authorization always uses the transaction.
  const [target, candidates] = await Promise.all([
    getPublicUserByAny(targetUserId),
    getActiveCommunityMembersForUsers(communityId, userIds),
  ])
  assert(target, 404, 'User not found')

  // Keep this lookup outside the serializable transaction. Whichever index the planner picks,
  // reading it inside makes unrelated bans conflict. A case resolved since then still takes the ban.
  const entity = { entityType: 'user', entityId: targetUserId } as const
  const openCase = await findOpenCaseForEntity(entity, { query: write })

  const result = await conflictOnSerializationFailure(async () => {
    await using query = await beginTransaction({ serializable: true })
    const options = { query }
    // A ban leaves nothing pending, so without an open case it records a resolved one. Inserting
    // it open and resolving it later writes index pages that unrelated bans also read, which
    // failed them with 40001.
    const caseId =
      openCase?.id ?? (await insertResolvedUserCase(targetUserId, currentUser.id, options))

    // A community range scan can predicate-lock unrelated memberships. Recheck by primary
    // key, falling back to the active pair lookup for missing, removed or replaced rows.
    let members =
      candidates.size === userIds.length
        ? await getActiveCommunityMembersById(
            [...candidates.values()].map(member => member.id),
            options,
          )
        : null
    if (!members || !userIds.every(id => members?.get(id)?.community_id === communityId)) {
      members = await getActiveCommunityMembersForUsers(communityId, userIds, options)
    }
    const targetMembership = members.get(targetUserId) ?? null
    const targetRoleBeforeBan = targetMembership?.role ?? null

    // Owners can never be banned, by anyone (including site admins) — a banned owner would
    // leave the community with no active owner.
    assert(targetMembership?.role !== 'owner', 403, 'Community owners cannot be banned')

    // Whether the caller is a plain community moderator (not owner/admin). Such callers may only
    // act on regular members, so their kick is also scoped to role = 'member'.
    let callerIsModeratorOnly = false
    if (!isAdmin) {
      const currentMembership = members.get(currentUser.id) ?? null
      assert(currentMembership, 403, 'Forbidden')
      assert(
        currentMembership.role === 'owner' || currentMembership.role === 'moderator',
        403,
        'Forbidden',
      )

      // Moderators can only ban users who are currently active regular members. Banning
      // non-members or privileged users is reserved for owners and site admins.
      if (currentMembership.role === 'moderator') {
        callerIsModeratorOnly = true
        assert(targetMembership?.role === 'member', 403, 'Moderators can only ban regular members')
      }
    }

    // Always insert a fresh row. Multiple concurrent active bans are allowed; a re-ban on an
    // already-banned user creates a second active row. Naturally expired bans (lifted_at IS NULL
    // but expires_at in the past) are left untouched so moderation history preserves their
    // original expiry.
    const { rows } = await write(
      sql`/* banUserFromCommunity:insert */
    INSERT INTO community_bans (community_id, user_id, banned_by_id, reason, expires_at, case_id)
    VALUES (${communityId}, ${targetUserId}, ${currentUser.id}, ${opts?.reason ?? null}, ${opts?.expiresAt ?? null}, ${caseId})
    RETURNING id, case_id, community_id, user_id, banned_by_id, reason, expires_at,
      created_at, updated_at, lifted_at, lifted_by_id
    `,
      options,
    )

    const ban = rows[0] as CommunityBan
    const reconciliationId = await recordCommunityBanReconciliation(
      communityId,
      targetUserId,
      options,
    )

    if (targetMembership) {
      // Kick active membership in the same transaction. Owners can never be kicked here (a racing
      // ownership transfer must not leave the community ownerless); a moderator caller is further
      // scoped to role = 'member' so a target promoted to moderator mid-race is not kicked either.
      const kickRolePredicate = callerIsModeratorOnly
        ? sql`AND role = 'member'`
        : sql`AND role <> 'owner'`
      // The kick WHERE is the promotion guard: RETURNING the role of the row this statement removed,
      // with no follow-up membership read.
      const kick = await writeCommunityMembershipMutation<{ role: CommunityMemberRole }>(
        sql`/* banUserFromCommunity:kick */
    UPDATE community_members
    SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${currentUser.id}
    WHERE id = ${targetMembership.id}
      AND removed_at IS NULL
    `
          .append(' ')
          .append(kickRolePredicate)
          .append(sql` RETURNING role`),
        { userIds: [targetUserId], communityIds: [communityId] },
        options,
      )

      if (kick.rows[0]?.role === 'moderator')
        await deleteCommunitySlot(communityId, targetUserId, options)
    }
    await recordModeratorAction(
      currentUser.id,
      {
        actionType: 'ban',
        communityId,
        targetUserId,
        reason: opts?.reason ?? null,
      },
      options,
    )

    await query.commit()
    return { ban, targetRoleBeforeBan, reconciliationId }
  }, 'Conflicting community change, please retry.')

  // Resolve after the commit. Writing the case inside the transaction let unrelated bans fail this
  // one with 40001, and its snapshot missed reports filed since. The ban stands if this fails.
  if (openCase) await maybeResolveCase(openCase.id, currentUser.id).catch(onError)

  void enqueueCommunityBanReconciliation(
    { id: result.reconciliationId },
    { jobId: result.reconciliationId },
  ).catch(onError)

  // Free agent prompt slots for banned moderators/owners
  if (result.targetRoleBeforeBan === 'moderator' || result.targetRoleBeforeBan === 'owner') {
    await enqueueOnCommunityAgentPromptsDeactivated(currentUser.id, targetUserId, communityId)
  }

  await invalidateCommunityMemberUserMetrics(targetUserId)

  import('@services/notifications/create-community-ban-notification')
    .then(m => m.createCommunityBanNotification(targetUserId, result.ban.id))
    .catch(onError)

  return result.ban
}
