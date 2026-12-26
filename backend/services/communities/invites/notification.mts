import sql from 'sql-template-strings'
import { write, type QueryOptions } from '@data-stores/psql'
import { getUserIdsBlockedOrMutedEitherWay } from '@services/entity-relations/check-block-mute'

export async function createCommunityInviteNotification(
  invitationId: string,
  userId: string,
  inviterId: string,
  community: string,
  username: string,
  options: QueryOptions,
) {
  const suppressed = await getUserIdsBlockedOrMutedEitherWay(inviterId, [userId], options)
  if (suppressed.has(userId)) return []
  const { rows } = await write<{ id: string }>(
    sql`/* createCommunityInviteNotification */
      INSERT INTO notifications (user_id, entity_type, kind, community_invite_id, event_key, target_path, params)
      VALUES (${userId}, 'community_invitation', 'community_invitation', ${invitationId},
        ${`community-invitation:${invitationId}`}, ${`/communities/invite/id-${invitationId}`},
        ${JSON.stringify({ community, username })}::jsonb)
      RETURNING id`,
    options,
  )
  return rows.map(row => ({ userId, notificationId: row.id }))
}
