import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Upsert one notification per distinct recipient and return the ids used for push dispatch. */
export async function createDirectMessageNotifications(
  userIds: string[],
  conversationId: string,
  options: QueryOptions = {},
): Promise<Array<{ user_id: string; id: string }>> {
  if (userIds.length === 0) return []
  const { rows } = await write(
    sql`/* createDirectMessageNotifications */
    INSERT INTO notifications (
      user_id,
      entity_type,
      conversation_id,
      kind,
      delivery_type,
      target_path
    )
    SELECT DISTINCT recipient.user_id, 'direct_message'::notification_entity_types,
      ${conversationId}::uuid, 'direct_message'::notification_kinds,
      'subscription'::notification_delivery_types, ${`/messages/${conversationId}`}
    FROM unnest(${userIds}::uuid[]) AS recipient(user_id)
    ORDER BY recipient.user_id ASC NULLS LAST
    ON CONFLICT (user_id, conversation_id, entity_type)
      WHERE conversation_id IS NOT NULL AND deleted_at IS NULL
    DO UPDATE SET
      id = uuidv7(),
      deleted_at = NULL,
      read_at = NULL,
      pushed_at = NULL
    RETURNING user_id, id
  `,
    options,
  )

  return rows as Array<{ user_id: string; id: string }>
}
