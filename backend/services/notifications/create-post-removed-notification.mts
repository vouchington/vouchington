import { registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { enqueueBulkDeliverNotificationPushIntents } from '@queues/notifications/enqueues'

export async function createPostRemovedNotification(
  authorUserId: string,
  postId: string,
  removal: { query: TransactionQuery } & (
    | { deleted: 'post' | 'comment'; communityId: string | null; disputeId?: never }
    | { communityId: string; changeId: string; disputeId?: never }
    | { communityId?: never; disputeId?: string }
  ),
): Promise<void> {
  // Consecutive site rejections confirm the same removal. Only a transition out of
  // rejected state starts a new interval. The caller already holds the post write lock.
  // Accepted limit: after 72 months, retention can purge the last non-reject
  // change. The site key can then change or repeat, duplicating or suppressing a notice.
  const deleted = 'deleted' in removal ? removal.deleted : null
  const eventKey =
    'deleted' in removal
      ? `${removal.deleted}-deleted:${postId}`
      : removal.communityId
        ? `post-removed:${removal.changeId}`
        : null
  const { disputeId } = removal
  const { rows } = await removal.query<{
    user_id: string
    id: string
  }>(sql`/* createPostRemovedNotification */
    INSERT INTO notifications (
      user_id,
      entity_type,
      post_id,
      community_id,
      review_dispute_id,
      kind,
      delivery_type,
      target_path,
      target_intent,
      event_key
    )
    VALUES (
      ${authorUserId}::uuid,
      ${disputeId ? 'review_dispute' : 'post'},
      ${disputeId ? null : postId}::uuid,
      ${removal.communityId ?? null}::uuid,
      ${disputeId ?? null}::uuid,
      ${disputeId ? 'review_actioned_removed' : 'post_removed'},
      'subscription',
      ${deleted === 'comment' ? null : deleted ? '/my/notifications' : '/my/removed-posts'},
      ${deleted === 'comment' ? 'notifications_inbox' : null},
      COALESCE(${eventKey}::text,
        'post-removed:site:' || ${postId}::text || ':' || COALESCE((
          SELECT id::text FROM post_clearance_changes
          WHERE post_id = ${postId} AND change_type <> 'reject'
          ORDER BY id DESC LIMIT 1
        ), 'initial')
      )
    )
    ON CONFLICT DO NOTHING
    RETURNING user_id, id
  `)
  const row = rows[0]
  if (row) {
    registerPostCommitAction(removal.query, async () => {
      await enqueueBulkDeliverNotificationPushIntents([
        { userId: row.user_id, notificationId: row.id },
      ])
    })
  }
}
