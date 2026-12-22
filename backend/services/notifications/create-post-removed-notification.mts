import { write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { enqueueBulkDeliverNotificationPushIntents } from '@queues/notifications/enqueues'

export async function createPostRemovedNotification(
  authorUserId: string,
  postId: string,
  removal: { changeId: string; communityId?: string; query?: TransactionQuery },
): Promise<void> {
  const execute = removal.query ?? write
  const eventKey = `post-removed:${removal.changeId}`
  const { rows } = await execute(sql`/* createPostRemovedNotification */
    INSERT INTO notifications (
      user_id,
      entity_type,
      post_id,
      community_id,
      kind,
      delivery_type,
      target_path,
      event_key
    )
    VALUES (
      ${authorUserId}::uuid,
      'post',
      ${postId}::uuid,
      ${removal.communityId ?? null}::uuid,
      'post_removed',
      'subscription',
      '/my/removed-posts',
      ${eventKey}
    )
    ON CONFLICT DO NOTHING
    RETURNING user_id, id
  `)
  const row = rows[0] as { user_id: string; id: string } | undefined
  if (row && !removal.query) {
    await enqueueBulkDeliverNotificationPushIntents([
      { userId: row.user_id, notificationId: row.id },
    ])
  }
}
