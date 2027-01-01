import { write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { DistributionRow } from './process-types.mts'
import { ensureNotificationPushIntents } from '@services/notifications'

export async function getDistributionForUpdate(
  distributionId: string,
  query: TransactionQuery,
): Promise<DistributionRow | null> {
  const { rows } = await query(sql`/* getDistributionForUpdate */
    SELECT
      follower_distributions.id, follower_distributions.sender_user_id,
      follower_distributions.action, follower_distributions.audience,
      follower_distributions.post_id, follower_distributions.rss_feed_item_id,
      follower_distributions.cursor_recipient_id, follower_distributions.completed_at,
      follower_distributions.failed_at, follower_distributions.created_at,
      users.username AS sender_username
    FROM follower_distributions
    JOIN users ON users.id = follower_distributions.sender_user_id
    WHERE follower_distributions.id = ${distributionId}
    -- lock-reason: prevents: committing recipient writes after a competing failure or cursor advance changes the selected chunk; writer: markFollowerDistributionFailed and advanceFollowerDistributionChunkCursor
    FOR UPDATE OF follower_distributions
  `)
  return (rows[0] as DistributionRow | undefined) ?? null
}

export type RecipientBatch = {
  ids: string[]
  hasMore: boolean
}

export async function getNextRecipientBatch(
  distribution: DistributionRow,
  chunkSize: number,
  query: TransactionQuery,
): Promise<RecipientBatch> {
  if (distribution.audience === 'selected_followers') {
    const statement = sql`/* getNextRecipientBatch:selected */
      SELECT recipients.recipient_user_id AS id
      FROM follower_distribution_selected_recipients recipients
      JOIN users ON users.id = recipients.recipient_user_id
      WHERE recipients.distribution_id = ${distribution.id}
        AND users.deleted_at IS NULL
    `
    if (distribution.cursor_recipient_id) {
      statement.append(sql` AND recipients.recipient_user_id > ${distribution.cursor_recipient_id}`)
    }
    statement.append(sql` ORDER BY recipients.recipient_user_id LIMIT ${chunkSize + 1}`)
    const { rows } = await query<{ id: string }>(statement)
    return {
      ids: rows.slice(0, chunkSize).map(row => row.id),
      hasMore: rows.length > chunkSize,
    }
  }

  const { rows } = await query<{ user_id: string }>(sql`/* getNextRecipientBatch */
    SELECT subject_id AS user_id
    FROM relation__user__follow__user
    WHERE object_id = ${distribution.sender_user_id}
      AND created_at <= ${distribution.created_at}
      AND (
        deleted_at IS NULL
        OR deleted_at > ${distribution.created_at}
      )
      AND (
        ${distribution.cursor_recipient_id}::uuid IS NULL
        OR subject_id > ${distribution.cursor_recipient_id}
      )
    ORDER BY subject_id
    LIMIT ${chunkSize}
  `)
  const ids = rows.map(row => row.user_id)
  return { ids, hasMore: ids.length === chunkSize }
}

export async function ensureDeliveryRows(
  distributionId: string,
  recipientIds: string[],
  query: TransactionQuery,
) {
  await query(sql`/* ensureDeliveryRows */
    INSERT INTO follower_distribution_deliveries (
      distribution_id,
      recipient_user_id
    )
    SELECT ${distributionId}, recipients.user_id
    FROM unnest(${recipientIds}::uuid[]) AS recipients(user_id)
    JOIN follower_distributions distribution ON distribution.id = ${distributionId}
    JOIN users sender ON sender.id = distribution.sender_user_id
    WHERE sender.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = sender.id AND lifted_at IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__block__user
        WHERE deleted_at IS NULL AND (
          (subject_id = sender.id AND object_id = recipients.user_id)
          OR (subject_id = recipients.user_id AND object_id = sender.id)
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__mute__user
        WHERE deleted_at IS NULL AND subject_id = recipients.user_id AND object_id = sender.id
      )
    ORDER BY recipients.user_id
    ON CONFLICT (distribution_id, recipient_user_id) DO NOTHING
  `)
}

export async function getUnpushedNotificationsForDeliveries(
  distributionId: string,
  recipientIds: string[],
  query: TransactionQuery,
) {
  const { rows } = await query(sql`/* getUnpushedNotificationsForDeliveries */
    SELECT notifications.user_id, notifications.id
    FROM follower_distribution_deliveries deliveries
    JOIN notifications
      ON notifications.user_id = deliveries.recipient_user_id
     AND notifications.id = deliveries.delivery_id
    WHERE deliveries.distribution_id = ${distributionId}
      AND deliveries.recipient_user_id = ANY(${recipientIds}::uuid[])
      AND notifications.deleted_at IS NULL
      AND notifications.pushed_at IS NULL
  `)
  const notifications = rows.map(row => ({
    userId: row.user_id as string,
    notificationId: row.id as string,
  }))
  await ensureNotificationPushIntents(notifications, { query })
  return notifications
}

export async function updateDistributionCursor(
  distributionId: string,
  recipientId: string,
  query: TransactionQuery,
) {
  await query(sql`/* updateDistributionCursor */
    UPDATE follower_distributions
    SET cursor_recipient_id = ${recipientId}
    WHERE id = ${distributionId}
  `)
}

export async function markDistributionCompleted(distributionId: string, query: TransactionQuery) {
  await query(sql`/* markDistributionCompleted */
    UPDATE follower_distributions
    SET completed_at = CURRENT_TIMESTAMP
    WHERE id = ${distributionId}
      AND completed_at IS NULL
      AND failed_at IS NULL
  `)
}

export async function markDistributionFailed(
  distributionId: string,
  reason: string,
  query: TransactionQuery,
) {
  await query(sql`/* markDistributionFailed */
    UPDATE follower_distributions
    SET failed_at = CURRENT_TIMESTAMP,
        failure_reason = ${reason}
    WHERE id = ${distributionId}
      AND completed_at IS NULL
      AND failed_at IS NULL
	  `)
}

export async function markFollowerDistributionFailed(
  distributionId: string,
  reason: string,
): Promise<void> {
  await write(sql`/* markFollowerDistributionFailed */
    UPDATE follower_distributions
    SET failed_at = CURRENT_TIMESTAMP,
      failure_reason = ${reason}
    WHERE id = ${distributionId}
      AND completed_at IS NULL
      AND failed_at IS NULL
  `)
}
