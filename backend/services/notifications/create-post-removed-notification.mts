import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { enqueueBulkDeliverNotificationPushIntents } from '@queues/notifications/enqueues'

export async function createPostRemovedNotification(
  authorUserId: string,
  postId: string,
  proofExpiry?: { clearanceChangeId: string; query: TransactionQuery },
): Promise<void> {
  const execute = proofExpiry?.query ?? write
  const eventKey = proofExpiry ? `post-removed:${proofExpiry.clearanceChangeId}` : null
  const { rows } = await execute(sql`/* createPostRemovedNotification */
    INSERT INTO notifications (
      user_id,
      entity_type,
      post_id,
      kind,
      delivery_type,
      target_path,
      event_key
    )
    VALUES (
      ${authorUserId}::uuid,
      'post',
      ${postId}::uuid,
      'post_removed',
      'subscription',
      '/my/appeals',
      ${eventKey}
    )
    ON CONFLICT DO NOTHING
    RETURNING user_id, id
  `)
  const row = rows[0] as { user_id: string; id: string } | undefined
  if (row && !proofExpiry) {
    await enqueueBulkDeliverNotificationPushIntents([
      { userId: row.user_id, notificationId: row.id },
    ])
  }
}
