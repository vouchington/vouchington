import type { TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'

export type NotificationEmailCleanupName =
  | 'ses_bounce_events'
  | 'system_pruned_notifications'
  | 'user_deleted_notifications'
  | 'moderation_email_sends'

export type Candidate = { id: string; user_id?: string; position_at: string | null }
export type Cursor = {
  cursor_at: string | null
  cursor_notification_id: string | null
  cursor_notification_partition_id: string | null
  sweep_cutoff_at: Date | null
}

export async function listNotificationEmailCandidates(
  query: TransactionQuery,
  name: NotificationEmailCleanupName,
  cutoff: Date,
  limit: number,
  cursor?: Cursor,
  lowerBoundDate?: Date,
): Promise<Candidate[]> {
  const notification = name.endsWith('_notifications')
  const parameters: unknown[] = [notification ? cutoff : getMinUuidv7ForDate(cutoff)]
  if (lowerBoundDate)
    parameters.push(notification ? lowerBoundDate : getMinUuidv7ForDate(lowerBoundDate))
  if (cursor?.cursor_notification_id) {
    parameters.push(
      cursor.cursor_at,
      cursor.cursor_notification_id,
      cursor.cursor_notification_partition_id,
    )
  }
  parameters.push(limit)
  // Notification tombstones span user partitions; the retention indexes serve this capped global keyset page.
  const { rows } = await query<Candidate>(
    name === 'ses_bounce_events'
      ? lowerBoundDate
        ? `/* listNotificationEmailRetentionCandidates */
     SELECT source.id, NULL::text AS position_at
     FROM amazon_ses_bounce_events source
     WHERE source.id < $1::uuid
       AND source.id >= $2::uuid
     ORDER BY source.id LIMIT $3`
        : `/* listNotificationEmailRetentionCandidates */
     SELECT source.id, NULL::text AS position_at
     FROM amazon_ses_bounce_events source
     WHERE source.id < $1::uuid
     ORDER BY source.id LIMIT $2`
      : name === 'moderation_email_sends'
        ? lowerBoundDate
          ? `/* listNotificationEmailRetentionCandidates */
     SELECT source.id, NULL::text AS position_at
     FROM user_moderation_email_sends source
     WHERE source.id < $1::uuid
       AND source.id >= $2::uuid
     ORDER BY source.id LIMIT $3`
          : `/* listNotificationEmailRetentionCandidates */
     SELECT source.id, NULL::text AS position_at
     FROM user_moderation_email_sends source
     WHERE source.id < $1::uuid
     ORDER BY source.id LIMIT $2`
        : name === 'system_pruned_notifications'
          ? lowerBoundDate
            ? cursor?.cursor_notification_id
              ? `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'system_pruned'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
       AND source.deleted_at >= $2::timestamptz
       AND (source.deleted_at, source.id, source.user_id) > ($3::timestamptz, $4::uuid, $5::uuid)
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $6`
              : `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'system_pruned'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
       AND source.deleted_at >= $2::timestamptz
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $3`
            : cursor?.cursor_notification_id
              ? `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'system_pruned'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
       AND (source.deleted_at, source.id, source.user_id) > ($2::timestamptz, $3::uuid, $4::uuid)
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $5`
              : `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'system_pruned'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $2`
          : lowerBoundDate
            ? cursor?.cursor_notification_id
              ? `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'user_deleted'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
       AND source.deleted_at >= $2::timestamptz
       AND (source.deleted_at, source.id, source.user_id) > ($3::timestamptz, $4::uuid, $5::uuid)
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $6`
              : `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'user_deleted'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
       AND source.deleted_at >= $2::timestamptz
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $3`
            : cursor?.cursor_notification_id
              ? `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'user_deleted'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
       AND (source.deleted_at, source.id, source.user_id) > ($2::timestamptz, $3::uuid, $4::uuid)
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $5`
              : `/* listNotificationEmailRetentionCandidates */
     SELECT source.user_id, source.id, source.deleted_at::text AS position_at
     FROM notifications source
     WHERE source.deleted_at < $1::timestamptz AND source.deleted_at IS NOT NULL AND source.delete_reason = 'user_deleted'
       AND source.event_key IS NULL AND source.entity_type <> 'copyright_notice'
     ORDER BY source.deleted_at, source.id, source.user_id LIMIT $2`,
    parameters,
  )
  return rows
}
