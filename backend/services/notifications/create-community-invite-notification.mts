import sql from 'sql-template-strings'
import { write, type QueryOptions } from '@data-stores/psql'

export async function createCommunityInviteNotification(
  invitationId: string,
  userId: string,
  options: QueryOptions,
) {
  const { rows } = await write<{ id: string }>(
    sql`/* createCommunityInviteNotification */
      INSERT INTO notifications (user_id, entity_type, kind, community_invite_id, event_key, target_path)
      SELECT ${userId}, 'community_invitation', 'community_invitation', ${invitationId},
        ${`community-invitation:${invitationId}`}, ${`/communities/invite/id-${invitationId}`}
      WHERE fn_community_invitation_names(${userId}, ${invitationId}) IS NOT NULL
      RETURNING id`,
    options,
  )
  return rows.map(row => ({ userId, notificationId: row.id }))
}
