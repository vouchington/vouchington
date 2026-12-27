import { writeCommunityMembershipMutation } from '@services/communities/members/write-membership'
import {
  read,
  beginTransaction,
  registerPostCommitAction,
  type TransactionQuery,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { getCommunity } from '../get.mts'
import { getCommunityMember } from '../members/get.mts'
import { assertNotBanned, communityBannedError, selectActiveBanIssuer } from '../bans/get.mts'
import type { RedeemedCommunityInvite } from '../types.mts'
import { invalidateCommunityMemberUserMetrics } from '../members/invalidate-user-metrics.mts'
import { hashCommunityInviteCode } from './code.mts'
import { deletePendingInvitesForMember } from './delete-pending-for-member.mts'
import { assertCommunityMembershipCapacity } from '../membership-limits.mts'

type InviteLookup = string | { invitationId: string }

export async function redeemInviteCode(
  currentUserId: string,
  code: InviteLookup,
  { query }: { query?: TransactionQuery } = {},
): Promise<RedeemedCommunityInvite> {
  // Call beginTransaction directly so interceptPostgresTransactionQueriesForTest can intercept owned transactions.
  if (!query) {
    await using transaction = await beginTransaction()
    const invite = await redeemInviteCodeOn(currentUserId, code, transaction)
    await transaction.commit()
    await invalidateCommunityMemberUserMetrics(currentUserId)
    return invite
  }
  const invite = await redeemInviteCodeOn(currentUserId, code, query)
  registerPostCommitAction(query, () => invalidateCommunityMemberUserMetrics(currentUserId))
  return invite
}

async function redeemInviteCodeOn(
  currentUserId: string,
  code: InviteLookup,
  query: TransactionQuery,
): Promise<RedeemedCommunityInvite> {
  const options = { query }
  const match =
    typeof code === 'string'
      ? sql`code_hash = ${hashCommunityInviteCode(code)}`
      : sql`id = ${code.invitationId} AND invited_user_id = ${currentUserId}`

  const { rows } = await read(
    sql`/* redeemInviteCode */
    SELECT 'community_invite'::text AS __entity_type,
      id, community_id, invited_user_id, invited_by_id,
      accepted_at, accepted_by_id, declined_at, revoked_at, created_at
    FROM community_invites
    WHERE `.append(match).append(sql`
      AND accepted_at IS NULL
      AND declined_at IS NULL
      AND revoked_at IS NULL
    LIMIT 1
    `),
    options,
  )

  const found = rows[0] as RedeemedCommunityInvite | undefined
  assert(found, 404, 'Invite not found or has expired')
  assert(
    found.invited_user_id == null || found.invited_user_id === currentUserId,
    403,
    'This invite was sent to a specific user',
  )

  const community = await getCommunity(found.community_id, options)
  assert(community, 404, 'Community not found')
  assert(!community.archived_at, 403, 'Community is archived')

  const existing = await getCommunityMember(found.community_id, currentUserId, options)
  assert(!existing, 409, 'You are already a member of this community')
  await assertNotBanned(found.community_id, currentUserId, options)
  await assertCommunityMembershipCapacity(currentUserId, found.community_id, options)

  // Accepting the invite and adding the member are one statement: the member row is derived from
  // the invite row this statement accepted. Recheck the code because reinviting rotates it on
  // the same row; a lost race inserts nothing and fails the count.
  const {
    rows: [result],
  } = await writeCommunityMembershipMutation<{
    accepted_count: number
    banned: boolean
    admitted: boolean
  }>(
    sql`/* redeemInviteCode:accept */
    WITH ban AS MATERIALIZED (`
      .append(selectActiveBanIssuer(found.community_id, currentUserId))
      .append(sql`), accepted AS (
      UPDATE community_invites
      SET accepted_at = CURRENT_TIMESTAMP,
          accepted_by_id = ${currentUserId}
      WHERE id = ${found.id}
        AND `)
      .append(match)
      // ast-grep-ignore: backend-no-stored-role-read -- reads the inviter's role, not the requester's
      .append(sql`
        AND accepted_at IS NULL
        AND declined_at IS NULL
        AND revoked_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM ban)
      RETURNING id
    ), cleared AS (
      DELETE FROM notifications
      WHERE user_id = ${currentUserId} AND community_invite_id IN (SELECT id FROM accepted)
    ), added AS (
      INSERT INTO community_members (community_id, user_id, role, approved_by_id)
      SELECT
        ${found.community_id},
        ${currentUserId},
        'member',
        CASE
          WHEN EXISTS (
            SELECT 1
            FROM community_members inviter
            WHERE inviter.community_id = ${found.community_id}
              AND inviter.user_id = ${found.invited_by_id}
              AND inviter.role IN ('owner', 'moderator')
              AND inviter.removed_at IS NULL
          ) OR EXISTS (
            SELECT 1
            FROM user_roles ur
            JOIN user_role_types urt ON urt.id = ur.role_type_id
            WHERE ur.user_id = ${found.invited_by_id}
              AND urt.slug = 'administrator'
          )
            THEN ${found.invited_by_id}::uuid
          ELSE NULL::uuid
        END
      FROM accepted
      ON CONFLICT (community_id, user_id) WHERE removed_at IS NULL DO NOTHING
      RETURNING community_id, user_id
    ), reconciliation AS (
      INSERT INTO community_ban_reconciliations (community_id, user_id)
      SELECT community_id, user_id FROM added
    )
    SELECT (SELECT COUNT(*)::int FROM accepted) AS accepted_count,
      EXISTS (SELECT 1 FROM ban) AS banned,
      EXISTS (SELECT 1 FROM added) AS admitted
    `),
    { userIds: [currentUserId], communityIds: [found.community_id] },
    options,
  )
  if (result?.banned) throw communityBannedError()
  assert(result?.accepted_count === 1, 409, 'Invite has already been redeemed')
  assert(result.admitted, 409, 'You are already a member of this community')
  await deletePendingInvitesForMember(found.community_id, currentUserId, options)

  return {
    ...found,
    accepted_at: new Date(),
    accepted_by_id: currentUserId,
  }
}
