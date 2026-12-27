import sql from 'sql-template-strings'
import assert from 'http-assert'
import { write } from '@data-stores/psql'
import { validateUUID } from '@modules/utils/ids'
import { hashCommunityInviteCode } from './code.mts'
import { redeemInviteCode } from './redeem.mts'

export async function previewCommunityInvite(userId: string, token: string) {
  const id = token.startsWith('id-') ? token.slice(3) : null
  if (id !== null) validateUUID(id)
  const hash = id === null ? hashCommunityInviteCode(token) : null
  // A link can be opened immediately after sending, before the replica catches up.
  const { rows } = await write<{ name: string }>(
    sql`/* previewCommunityInvite */
    SELECT c.name FROM community_invites i
    JOIN communities c ON c.id = i.community_id
    WHERE i.invited_user_id = ${userId} AND i.accepted_at IS NULL
      AND i.declined_at IS NULL AND i.revoked_at IS NULL AND c.archived_at IS NULL
      AND c.deleted_at IS NULL
      AND (i.id = ${id} OR i.code_hash = ${hash})
    LIMIT 1`,
  )
  return { name: rows[0]?.name ?? null }
}

export async function decideCommunityInvite(
  userId: string,
  invitationId: string,
  decision: 'accept' | 'decline',
) {
  validateUUID(invitationId)
  if (decision === 'accept') {
    const invite = await redeemInviteCode(userId, { invitationId })
    return { community_id: invite.community_id }
  }
  const { rows } = await write(sql`/* declineCommunityInvite */
    WITH declined AS (
      UPDATE community_invites SET declined_at = CURRENT_TIMESTAMP
      WHERE id = ${invitationId} AND invited_user_id = ${userId}
        AND accepted_at IS NULL AND declined_at IS NULL AND revoked_at IS NULL
      RETURNING id
    ), cleared AS (
      DELETE FROM notifications
      WHERE user_id = ${userId} AND community_invite_id IN (SELECT id FROM declined)
    )
    SELECT id FROM declined`)
  assert(rows.length, 404, 'Invite not found or has expired')
  return { community_id: null }
}
