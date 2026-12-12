import { write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { INVALID_INPUT } from '@modules/on-error/error-codes'
import { notificationsWorkMaxValues } from '@services/notifications/work-limits'
import { sharedDbCursorScope, sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'

export type NotificationPushIntentRecoveryCursor = {
  updatedAt: string
  userId: string
  notificationId: string
}

export type AvailableNotificationPushIntent = {
  user_id: string
  notification_id: string
  updated_at: string
  scan_before: string
}

class InvalidPushIntentLimitError extends TypeError {
  readonly code = INVALID_INPUT
}

export async function listAvailableNotificationPushIntents(
  limit: number,
  page: QueryOptions & {
    scanBefore?: string
    after?: NotificationPushIntentRecoveryCursor
    notificationIds?: readonly string[]
  } = {},
): Promise<AvailableNotificationPushIntent[]> {
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new InvalidPushIntentLimitError('Push intent limit must be positive')
  if (page.notificationIds?.length === 0) return []
  const cursor = page.after
  const cursorScope =
    cursor?.updatedAt && cursor.userId && cursor.notificationId
      ? sharedDbCursorScope(cursor.notificationId)
      : sharedDbIdsScope(page.notificationIds)
  observeSharedDbScope(
    'listAvailableNotificationPushIntents',
    page.notificationIds ? sharedDbIdsScope(page.notificationIds) : cursorScope,
  )
  const scanBefore = page.scanBefore ?? null
  const query = sql`
    /* listAvailableNotificationPushIntents */
    WITH scan AS (
      SELECT COALESCE(${scanBefore}::timestamptz, CURRENT_TIMESTAMP) AS scan_before
    )
    SELECT intent.user_id, intent.notification_id,
      intent.updated_at::text AS updated_at, scan.scan_before::text AS scan_before
    FROM notification_push_intents intent
    CROSS JOIN scan
    WHERE intent.status = 'pending'
      AND (intent.lease_expires_at IS NULL OR intent.lease_expires_at <= CURRENT_TIMESTAMP)
      AND intent.updated_at <= scan.scan_before
  `
  if (page.notificationIds)
    query.append(sql` AND intent.notification_id = ANY(${[...page.notificationIds]}::uuid[])`)
  if (cursor)
    query.append(sql`
      AND (intent.updated_at, intent.user_id, intent.notification_id) >
        (${cursor.updatedAt}::timestamptz, ${cursor.userId}::uuid, ${cursor.notificationId}::uuid)
    `)
  query.append(sql`
    ORDER BY intent.updated_at, intent.user_id, intent.notification_id
    LIMIT LEAST(${limit}::bigint, ${notificationsWorkMaxValues.push_intent_recovery_page_size}::bigint)
  `)
  const { rows } = await write<AvailableNotificationPushIntent>(query, page)
  return rows
}
