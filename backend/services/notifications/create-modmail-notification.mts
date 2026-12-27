import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Upsert one modmail notification per distinct recipient in one statement. */
export async function createModmailNotifications(
  userIds: string[],
  conversationId: string,
  communityId: string,
  options: QueryOptions = {},
): Promise<Array<{ user_id: string; id: string }>> {
  if (userIds.length === 0) return []
  // The id, not the slug: this path is stored, and a community can change its slug.
  const targetPath = `/messages/modmail/${communityId}/${conversationId}`
  const { rows } = await write(
    sql`/* createModmailNotifications */
    INSERT INTO notifications (
      user_id,
      entity_type,
      conversation_id,
      kind,
      delivery_type,
      target_path
    )
    SELECT DISTINCT recipient.user_id, 'modmail'::notification_entity_types,
      ${conversationId}::uuid, 'modmail'::notification_kinds,
      'subscription'::notification_delivery_types, ${targetPath}
    FROM unnest(${userIds}::uuid[]) AS recipient(user_id)
    ORDER BY recipient.user_id ASC NULLS LAST
    ON CONFLICT (user_id, conversation_id, entity_type)
      WHERE conversation_id IS NOT NULL AND deleted_at IS NULL
    DO UPDATE SET
      id = uuidv7(),
      deleted_at = NULL,
      read_at = NULL,
      pushed_at = NULL,
      target_path = EXCLUDED.target_path
    RETURNING user_id, id
  `,
    options,
  )

  return rows as Array<{ user_id: string; id: string }>
}
