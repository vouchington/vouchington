import { read, write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getNotificationsWorkLimit } from './work-limits.mts'
import { enqueueMarkAllNotificationsReadContinuation } from '@queues/notifications/enqueues/mark-all-read'

// Data-changing CTEs share the pre-update snapshot. Exclude the rows returned
// by marked to count the remaining unread rows in that same statement.
function remainingUnread(userId: string) {
  const cap = getNotificationsWorkLimit('unread_count_cap')
  return sql`
    SELECT (EXTRACT(EPOCH FROM statement_timestamp()) * 1000000)::float8 AS unread_count_observed_at_us,
      LEAST(total, ${cap}) AS unread_count, total > ${cap} AS unread_count_capped
    FROM (
      SELECT COUNT(*)::int AS total FROM (
        SELECT 1 FROM notifications
        WHERE user_id = ${userId} AND deleted_at IS NULL AND read_at IS NULL
          AND id NOT IN (SELECT id FROM marked)
        LIMIT ${cap + 1}
      ) bounded_unread
    ) remaining`
}

type UnreadCount = {
  unread_count_observed_at_us: number
  unread_count: number
  unread_count_capped: boolean
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const { rows } = await write<UnreadCount>(
    sql`/* markNotificationRead */
    WITH marked AS (
      UPDATE notifications
      SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE user_id = ${userId} AND id = ${notificationId} AND deleted_at IS NULL
      RETURNING id
    )
  `
      .append(remainingUnread(userId))
      .append(sql` WHERE EXISTS (SELECT 1 FROM marked)`),
  )
  return rows[0]
}

/**
 * Resolves the navigation target of one of the user's notifications. With `markRead` the same
 * statement also records the read state; without it nothing is written.
 */
export async function getNotificationRedirectTarget(
  userId: string,
  notificationId: string,
  options: QueryOptions & { markRead: boolean },
) {
  const { rows } = await write(
    sql`/* getNotificationRedirectTarget */
    WITH target AS (
      SELECT user_id, id, target_path
      FROM notifications
      WHERE user_id = ${userId}
        AND id = ${notificationId}
        AND deleted_at IS NULL
    ),
    marked AS (
      UPDATE notifications
      SET read_at = COALESCE(notifications.read_at, CURRENT_TIMESTAMP)
      FROM target
      WHERE ${options.markRead}::boolean
        AND notifications.user_id = target.user_id
        AND notifications.id = target.id
    )
    SELECT target_path FROM target
  `,
    options,
  )

  return (rows[0]?.target_path as string | undefined) ?? null
}

export type MarkAllNotificationsReadPage = UnreadCount &
  (
    | { marked_read: number; has_more: true; through_id: string; last_page_id: string }
    | {
        marked_read: number
        has_more: false
        through_id: string | null
        last_page_id: string | null
      }
  )

/** One atomic page. The first call fixes an upper ID for background continuation. */
export async function markAllNotificationsRead(
  userId: string,
  throughId: string | null = null,
): Promise<MarkAllNotificationsReadPage> {
  const pageSize = getNotificationsWorkLimit('mark_all_read_page_size')
  const { rows } = await write(
    sql`/* markAllNotificationsRead */
    WITH boundary AS MATERIALIZED (
      SELECT id
      FROM notifications
      WHERE user_id = ${userId}
        AND ${throughId}::uuid IS NULL
        AND deleted_at IS NULL
        AND read_at IS NULL
      -- read_at is NULL throughout. Its sort key lets the unread index supply the limit.
      ORDER BY id DESC, read_at
      LIMIT 1
    ), candidates AS MATERIALIZED (
      SELECT n.id
      FROM notifications n
      WHERE n.user_id = ${userId}
        AND n.deleted_at IS NULL
        AND n.read_at IS NULL
        AND n.id <= COALESCE(${throughId}::uuid, (SELECT id FROM boundary))
      ORDER BY n.id
      LIMIT ${pageSize + 1}
    ), page AS MATERIALIZED (
      SELECT id FROM candidates ORDER BY id LIMIT ${pageSize}
    ), marked AS (
      -- An id array pins the primary-key probe; joining to page lets the planner hash-join
      -- and sequentially scan the whole partition once its statistics describe the inbox.
      UPDATE notifications n
      SET read_at = CURRENT_TIMESTAMP
      WHERE n.user_id = ${userId} AND n.id = ANY(ARRAY(SELECT id FROM page))
        AND n.deleted_at IS NULL AND n.read_at IS NULL
      RETURNING n.id
    )
    SELECT counts.*,
      (SELECT count(*)::integer FROM marked) AS marked_read,
      (SELECT count(*) FROM candidates) > ${pageSize} AS has_more,
      COALESCE(${throughId}::uuid, (SELECT id FROM boundary)) AS through_id,
      (SELECT id FROM page ORDER BY id DESC LIMIT 1) AS last_page_id
    FROM (`
      .append(remainingUnread(userId))
      .append(sql`) counts`),
  )

  const result = rows[0] as MarkAllNotificationsReadPage
  if (result.has_more) {
    // Concurrent updates can leave nothing to mark. The inspected page still identifies the continuation.
    await enqueueMarkAllNotificationsReadContinuation({
      userId,
      throughId: result.through_id,
      lastPageId: result.last_page_id,
    })
  }
  return result
}

export async function deleteNotification(userId: string, notificationId: string) {
  const { rowCount } = await write(sql`/* deleteNotification */
    UPDATE notifications
    SET deleted_at = CURRENT_TIMESTAMP,
        delete_reason = 'user_deleted'
    WHERE user_id = ${userId}
      AND id = ${notificationId}
      AND deleted_at IS NULL
  `)

  return (rowCount ?? 0) > 0
}

export async function hasNotification(userId: string, notificationId: string) {
  const { rows } = await read(sql`/* hasNotification */
    SELECT 1
    FROM notifications
    WHERE user_id = ${userId}
      AND id = ${notificationId}
      AND deleted_at IS NULL
    LIMIT 1
  `)

  return rows.length > 0
}
