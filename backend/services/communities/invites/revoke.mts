import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { getCommunityWithViewer } from '../load-with-viewer.mts'
import type { CommunityInvite } from '../types.mts'

export async function revokeInvite(currentUserId: string, inviteId: string): Promise<void> {
  const { rows } = await read(
    sql`/* revokeInvite */
    SELECT community_id, accepted_at, declined_at, revoked_at
    FROM community_invites
    WHERE id = ${inviteId}
    LIMIT 1
    `,
  )

  const invite = rows[0] as
    | Pick<CommunityInvite, 'community_id' | 'accepted_at' | 'declined_at' | 'revoked_at'>
    | undefined
  assert(invite, 404, 'Invite not found')
  assert(
    !invite.revoked_at && !invite.declined_at && !invite.accepted_at,
    422,
    'Invite has already been used or revoked',
  )

  const loaded = await getCommunityWithViewer(invite.community_id, currentUserId)
  assert(loaded, 404, 'Community not found')
  const { community, membership } = loaded
  assert(!community.archived_at, 403, 'Community is archived')
  assert(membership?.role === 'owner' || membership?.role === 'moderator', 403, 'Forbidden')

  await write(
    sql`/* revokeInvite:revoke */
    WITH revoked AS (
      UPDATE community_invites
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE id = ${inviteId}
        AND declined_at IS NULL AND revoked_at IS NULL AND accepted_at IS NULL
      RETURNING id, invited_user_id
    )
    DELETE FROM notifications n USING revoked
    WHERE n.user_id = revoked.invited_user_id AND n.community_invite_id = revoked.id
    `,
  )
}
