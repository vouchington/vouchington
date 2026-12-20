/* oxlint-disable no-await-in-loop -- child families must be drained in FK order within one capped transaction. */
import type { TransactionQuery } from '@data-stores/psql'
import { DATA_RETENTION_MAX_VALUES } from './config.mts'
import { getRetentionCutoffDate } from './cleanup-options.mts'
import type {
  OperationalTombstoneCursor as Cursor,
  OperationalTombstonePageResult,
} from './cleanup-operational-tombstone-types.mts'
import { CHILD_STAGES } from './cleanup-deleted-conversation-stages.mts'
import {
  checkpoint,
  hasNotifications,
  hasPendingPushIntent,
  listCandidate,
} from './cleanup-deleted-conversation-cursor.mts'

/** One staged SQL page inside its caller-owned short transaction. */
export async function cleanupDeletedConversationPage(
  query: TransactionQuery,
  batchSize: number,
  options: { now?: Date },
): Promise<OperationalTombstonePageResult> {
  await query(
    `/* ensureDeletedConversationRetentionCursor */
     INSERT INTO operational_tombstone_retention_cursors (cleanup_name)
     VALUES ('deleted_conversations') ON CONFLICT DO NOTHING`,
  )
  const cursor = (
    await query<Cursor>(
      `/* lockDeletedConversationRetentionCursor */
       -- lock-reason: prevents: overwriting a newer checkpoint; writer: concurrent conversation drain.
       SELECT cursor_at::text AS cursor_at, cursor_record_id, sweep_cutoff_at
       FROM operational_tombstone_retention_cursors
       WHERE cleanup_name = 'deleted_conversations' FOR UPDATE`,
    )
  ).rows[0]
  const cutoff = cursor.sweep_cutoff_at ?? getRetentionCutoffDate(30, options.now)
  const candidate = await listCandidate(query, cutoff, cursor)
  if (!candidate) {
    await checkpoint(query, null, null)
    return { deleted: 0, hasMore: false, continuation: null, stalled: false }
  }

  if (await hasPendingPushIntent(query, candidate.id)) {
    await checkpoint(query, candidate, cutoff)
    return {
      deleted: 0,
      hasMore: true,
      continuation: { at: candidate.position_at, id: candidate.id },
      stalled: false,
    }
  }

  // lock-reason: prevents: cascading newly admitted push work during the bounded drain; writer: notification intent capture.
  const notification = await query<{ user_id: string; id: string }>(
    `/* listDeletedConversationNotification */
     SELECT user_id, id FROM notifications
     WHERE conversation_id = $1::uuid
     ORDER BY conversation_id, id, user_id
     LIMIT 1 FOR UPDATE SKIP LOCKED`,
    [candidate.id],
  )
  const firstNotification = notification.rows[0]
  if (firstNotification) {
    // lock-reason: prevents: deleting a push intent or cascading a receipt during a concurrent delivery transition; writer: notification push claim and receipt persistence.
    const intent = await query<{ status: string }>(
      `/* lockDeletedConversationPushIntent */
       SELECT status FROM notification_push_intents
       WHERE user_id = $1::uuid AND notification_id = $2::uuid FOR UPDATE SKIP LOCKED`,
      [firstNotification.user_id, firstNotification.id],
    )
    if (!intent.rows[0]) {
      const lockedIntent = await query<{ remaining: boolean }>(
        `/* hasLockedDeletedConversationPushIntent */
         SELECT EXISTS (
           SELECT 1 FROM notification_push_intents
           WHERE user_id = $1::uuid AND notification_id = $2::uuid LIMIT 1
         ) AS remaining`,
        [firstNotification.user_id, firstNotification.id],
      )
      if (lockedIntent.rows[0]?.remaining) {
        await checkpoint(query, cursor, cutoff)
        return { deleted: 0, hasMore: true, continuation: null, stalled: true }
      }
    }
    if (intent.rows[0]?.status === 'pending') {
      await checkpoint(query, candidate, cutoff)
      return {
        deleted: 0,
        hasMore: true,
        continuation: { at: candidate.position_at, id: candidate.id },
        stalled: false,
      }
    }
    const receiptPage = await query<{ subscription_id: string }>(
      `/* listDeletedConversationNotificationReceiptPage */
       -- lock-reason: prevents: waiting on a receipt while holding its intent; writer: push outcome persistence.
       SELECT subscription_id FROM notification_push_intent_subscription_receipts
       WHERE user_id = $1::uuid AND notification_id = $2::uuid
       ORDER BY user_id, notification_id, subscription_id
       LIMIT $3 FOR UPDATE SKIP LOCKED`,
      [
        firstNotification.user_id,
        firstNotification.id,
        Math.min(batchSize, DATA_RETENTION_MAX_VALUES.batch_size),
      ],
    )
    if (receiptPage.rows.length > 0) {
      await query(
        `/* deleteDeletedConversationNotificationReceiptPage */
         -- no-mistakes-bound postgres-bounded-statements rows<=5000: DATA_RETENTION_MAX_VALUES.batch_size caps the locked subscription IDs. Each completes one receipt primary key with the user and notification IDs.
         DELETE FROM notification_push_intent_subscription_receipts
         WHERE user_id = $1::uuid AND notification_id = $2::uuid
           -- Cost the lookup without exposing the whole locked page as constants.
           AND subscription_id = ANY((SELECT $3::uuid[])::uuid[])`,
        [
          firstNotification.user_id,
          firstNotification.id,
          receiptPage.rows.map(receipt => receipt.subscription_id),
        ],
      )
      await checkpoint(query, cursor, cutoff)
      return { deleted: 0, hasMore: true, continuation: null, stalled: false }
    }
    const remainingReceipts = await query<{ remaining: boolean }>(
      `/* hasDeletedConversationNotificationReceipts */
       SELECT EXISTS (
         SELECT 1 FROM notification_push_intent_subscription_receipts
         WHERE user_id = $1::uuid AND notification_id = $2::uuid LIMIT 1
       ) AS remaining`,
      [firstNotification.user_id, firstNotification.id],
    )
    if (remainingReceipts.rows[0]?.remaining) {
      await checkpoint(query, cursor, cutoff)
      return { deleted: 0, hasMore: true, continuation: null, stalled: true }
    }
    await deleteRetainedConversationNotification(query, firstNotification, candidate.id)
    await checkpoint(query, cursor, cutoff)
    return { deleted: 0, hasMore: true, continuation: null, stalled: false }
  }
  if (await hasNotifications(query, candidate.id)) {
    await checkpoint(query, cursor, cutoff)
    return { deleted: 0, hasMore: true, continuation: null, stalled: true }
  }

  // Stop at the first child family with work or locked rows to bound the drain before CASCADE.
  let childPageStalled: boolean | undefined
  for (const stage of CHILD_STAGES) {
    const deleted = await stage.deletion(query, candidate.id, batchSize)
    if ((deleted.rowCount ?? 0) > 0) {
      childPageStalled = false
      break
    }
    const remains = await stage.remaining(query, candidate.id)
    if (remains.rows[0]?.remaining) {
      childPageStalled = true
      break
    }
  }
  if (childPageStalled !== undefined) {
    await checkpoint(query, cursor, cutoff)
    return { deleted: 0, hasMore: true, continuation: null, stalled: childPageStalled }
  }
  const { rowCount } = await query(
    `/* deleteEmptyRetainedConversation */
     DELETE FROM conversations
     WHERE id = $1::uuid AND deleted_at < $2::timestamptz
       AND channel_type IN ('chat', 'direct_message')`,
    [candidate.id, cutoff],
  )
  await checkpoint(query, candidate, cutoff)
  return {
    deleted: rowCount ?? 0,
    hasMore: true,
    continuation: { at: candidate.position_at, id: candidate.id },
    stalled: false,
  }
}

/** Remove the terminal push intent before its notification, preserving their FK order. */
async function deleteRetainedConversationNotification(
  query: TransactionQuery,
  notification: { user_id: string; id: string },
  conversationId: string,
): Promise<void> {
  await query(
    `/* deleteDeletedConversationNotificationIntent */
     DELETE FROM notification_push_intents
     WHERE user_id = $1::uuid AND notification_id = $2::uuid
       AND status IN ('delivered', 'suppressed')`,
    [notification.user_id, notification.id],
  )
  await query(
    `/* deleteDeletedConversationNotification */
     DELETE FROM notifications
     WHERE user_id = $1::uuid AND id = $2::uuid AND conversation_id = $3::uuid`,
    [notification.user_id, notification.id, conversationId],
  )
}
