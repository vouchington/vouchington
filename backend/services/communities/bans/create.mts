import { deleteCommunitySlot } from '../delete-community-slot.mts'
import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { isAdminUser } from '@services/users/authorization'
import { getPublicUserByAny } from '@services/users/get'
import { getActiveCommunityMembersForUsers } from '../members/batch.mts'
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

type BanInsertRow = CommunityBan & {
  actor_role: CommunityMemberRole | null
  target_role: CommunityMemberRole | null
}

export async function banUserFromCommunity(
  currentUser: PrivateUser,
  communityId: string,
  targetUserId: string,
  opts?: { reason?: string; expiresAt?: Date; bypassCommunityMemberCheck?: boolean },
): Promise<CommunityBan> {
  assert(currentUser.id !== targetUserId, 422, 'You cannot ban yourself')
  const isAdmin = isAdminUser(currentUser) || (opts?.bypassCommunityMemberCheck ?? false)
  const target = await getPublicUserByAny(targetUserId)
  assert(target, 404, 'User not found')

  // The lookup stays outside the transaction. A case resolved since then still takes the ban.
  const entity = { entityType: 'user', entityId: targetUserId } as const
  const openCase = await findOpenCaseForEntity(entity, { query: write })

  // READ COMMITTED: bans only insert ban rows, and each write guards itself. A removal or demotion
  // of the caller that commits before the insert statement refuses the ban; one in flight may not.
  // A classifier slot the target claims at the same moment may likewise outlive the kick.
  await using query = await beginTransaction()
  const options = { query }
  // A ban leaves nothing pending, so without an open case it records a resolved one.
  const caseId =
    openCase?.id ?? (await insertResolvedUserCase(targetUserId, currentUser.id, options))

  // Always insert a fresh row. Multiple concurrent active bans are allowed; a re-ban on an
  // already-banned user creates a second active row. Naturally expired bans (lifted_at IS NULL
  // but expires_at in the past) are left untouched so moderation history preserves their
  // original expiry. Owners can never be banned, by anyone (including site admins), and a
  // moderator can only ban an active regular member. The gate returns both roles either way.
  const { rows } = await write<BanInsertRow>(
    sql`/* banUserFromCommunity:insert */
    WITH gate AS (
      SELECT
        (SELECT role FROM community_members
          WHERE community_id = ${communityId} AND user_id = ${currentUser.id}
            AND removed_at IS NULL) AS actor_role,
        (SELECT role FROM community_members
          WHERE community_id = ${communityId} AND user_id = ${targetUserId}
            AND removed_at IS NULL) AS target_role
    ),
    inserted AS (
      INSERT INTO community_bans (community_id, user_id, banned_by_id, reason, expires_at, case_id)
      SELECT ${communityId}::uuid, ${targetUserId}::uuid, ${currentUser.id}::uuid,
        ${opts?.reason ?? null}::text, ${opts?.expiresAt ?? null}::timestamptz, ${caseId}::uuid
      FROM gate
      WHERE gate.target_role IS DISTINCT FROM 'owner'
        AND (
          ${isAdmin}::boolean
          OR gate.actor_role = 'owner'
          OR (gate.actor_role = 'moderator' AND gate.target_role = 'member')
        )
      RETURNING id, case_id, community_id, user_id, banned_by_id, reason, expires_at,
        created_at, updated_at, lifted_at, lifted_by_id
    )
    SELECT gate.actor_role, gate.target_role, inserted.*
    FROM gate LEFT JOIN inserted ON true
    `,
    options,
  )
  const { actor_role: actorRole, target_role: targetRole, ...ban } = rows[0]!

  assert(targetRole !== 'owner', 403, 'Community owners cannot be banned')
  assert(isAdmin || actorRole === 'owner' || actorRole === 'moderator', 403, 'Forbidden')
  // Such callers may only act on regular members, so their kick is scoped to them too.
  const callerIsModeratorOnly = !isAdmin && actorRole === 'moderator'
  assert(
    !callerIsModeratorOnly || targetRole === 'member',
    403,
    'Moderators can only ban regular members',
  )

  const reconciliationId = await recordCommunityBanReconciliation(
    communityId,
    targetUserId,
    options,
  )

  let kickedRole: CommunityMemberRole | undefined
  if (targetRole) {
    // Kick the active membership in the same transaction. The role filter is the promotion guard:
    // an owner is never kicked, and a moderator caller never kicks a newly promoted target.
    const kick = await writeCommunityMembershipMutation<{ role: CommunityMemberRole }>(
      sql`/* banUserFromCommunity:kick */
    UPDATE community_members
    SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ${currentUser.id}
    WHERE community_id = ${communityId}
      AND user_id = ${targetUserId}
      AND removed_at IS NULL
      AND role <> 'owner'
      AND (NOT ${callerIsModeratorOnly}::boolean OR role = 'member')
    RETURNING role`,
      { userIds: [targetUserId], communityIds: [communityId] },
      options,
    )
    kickedRole = kick.rows[0]?.role

    if (!kickedRole) {
      // The member left, or gained a role this caller cannot ban. Only the latter refuses the
      // ban; reconciliation removes a member who has rejoined.
      const current = (
        await getActiveCommunityMembersForUsers(communityId, [targetUserId], options)
      ).get(targetUserId)
      assert(current?.role !== 'owner', 403, 'Community owners cannot be banned')
      assert(
        !callerIsModeratorOnly || !current || current.role === 'member',
        403,
        'Moderators can only ban regular members',
      )
    }
    if (kickedRole === 'moderator') await deleteCommunitySlot(communityId, targetUserId, options)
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

  // Resolve after the commit. The ban stands if this fails.
  if (openCase) await maybeResolveCase(openCase.id, currentUser.id).catch(onError)

  void enqueueCommunityBanReconciliation(
    { id: reconciliationId },
    { jobId: reconciliationId },
  ).catch(onError)

  // Free agent prompt slots for banned moderators
  if (kickedRole === 'moderator') {
    await enqueueOnCommunityAgentPromptsDeactivated(currentUser.id, targetUserId, communityId)
  }

  await invalidateCommunityMemberUserMetrics(targetUserId)

  import('@services/notifications/create-community-ban-notification')
    .then(m => m.createCommunityBanNotification(targetUserId, ban.id, communityId))
    .catch(onError)

  return ban
}
