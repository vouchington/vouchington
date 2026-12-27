import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Insert in recipient order so concurrent applications acquire unread keys consistently. */
export async function createCommunityApplicationNotifications(
  query: TransactionQuery,
  communityId: string,
  applicantId: string,
) {
  const { rows } = await write<{ user_id: string; id: string }>(
    sql`/* createCommunityApplicationNotifications */
      INSERT INTO notifications (user_id, entity_type, kind, community_id)
      SELECT cm.user_id, 'community_application_received', 'community_application_received',
        cm.community_id
      FROM community_members cm
      JOIN users u ON u.id = cm.user_id
      WHERE cm.community_id = ${communityId} AND cm.user_id <> ${applicantId}
        AND cm.removed_at IS NULL AND cm.role IN ('owner', 'moderator')
        AND u.deleted_at IS NULL AND NOT EXISTS (
          SELECT 1 FROM user_suspensions us WHERE us.user_id = cm.user_id AND us.lifted_at IS NULL)
        AND (NOT cm.should_suppress_community_digests_while_on_vacation OR NOT EXISTS (
          SELECT 1 FROM community_member_vacations v WHERE v.community_id = cm.community_id
            AND v.user_id = cm.user_id AND v.starts_at <= CURRENT_TIMESTAMP
            AND (v.ends_at IS NULL OR v.ends_at > CURRENT_TIMESTAMP)))
      ORDER BY cm.user_id, cm.community_id
      ON CONFLICT (user_id, community_id)
        WHERE kind = 'community_application_received'::notification_kinds
          AND read_at IS NULL AND deleted_at IS NULL
      DO NOTHING RETURNING user_id, id`,
    { query },
  )
  return rows.map(row => ({ userId: row.user_id, notificationId: row.id }))
}
