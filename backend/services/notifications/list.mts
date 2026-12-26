import { read, write, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import { hydrateNotifications } from './hydrate-notifications.mts'
import { mapNotificationRow } from './shared.mts'
import type {
  NotificationResult,
  NotificationsResponseBody,
  NotificationsUnreadSummaryResponseBody,
} from './types.mts'
import { getNotificationsWorkLimit, UNREAD_SUMMARY_MAX_PAGE_SIZE } from './work-limits.mts'

export async function listNotifications(
  userId: string,
  options: QueryOptions & { after?: string; limit?: number } = {},
) {
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100)
  let afterId: string | undefined

  if (options.after) {
    const cursor = decodeUuidCursor(options.after, isSimpleCursor, 'Invalid cursor format')
    afterId = cursor.id
  }

  const query = sql`/* listNotifications */
    SELECT
      id,
      user_id,
      entity_type,
      kind,
      COALESCE(fn_community_invitation_names(user_id, community_invite_id), params) AS params,
      post_id,
      rss_feed_item_id,
      actor_user_id,
      sent_by_id,
      moderation_report_id,
      review_dispute_id,
      user_warning_id,
      moderation_appeal_id,
      conversation_id,
      community_id,
      community_application_id,
      household_id,
      copyright_notice_id,
      copyright_notice_delivery_work_item_id,
      top_post_id,
      event_key,
      target_path,
      fn_notification_target_entity(entity_type, community_id, household_id) AS target_entity,
      target_intent,
      read_at,
      pushed_at,
      deleted_at,
      created_at,
      updated_at
    FROM notifications
    WHERE user_id = ${userId}
      AND deleted_at IS NULL
      AND (community_invite_id IS NULL OR fn_community_invitation_names(user_id, community_invite_id) IS NOT NULL)
  `

  if (afterId) {
    query.append(sql` AND id < ${afterId}`)
  }

  query.append(sql`
    ORDER BY id DESC
    LIMIT ${limit + 1}
  `)

  const { rows } = await read(query, options)
  const hasNextPage = rows.length > limit
  const notifications: NotificationsResponseBody['notifications'] = {}
  const results: NotificationResult[] = []
  for (const row of rows) {
    if (results.length >= limit) break
    const notification = mapNotificationRow(row as Record<string, unknown>)
    notifications[notification.id] = notification
    results.push({
      __entity_type: 'notification',
      id: notification.id,
      read_at: notification.read_at,
    })
  }

  return {
    results,
    notifications,
    ...(await hydrateNotifications(userId, Object.values(notifications), options)),
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: results[0] ? encodeCursor({ id: results[0].id }) : null,
      end_cursor: hasNextPage && results.at(-1) ? encodeCursor({ id: results.at(-1)!.id }) : null,
    },
  } satisfies NotificationsResponseBody
}

export async function getUnreadNotificationsSummary(
  userId: string,
  limit = 10,
  options: QueryOptions = {},
): Promise<NotificationsUnreadSummaryResponseBody> {
  const safeLimit = Math.min(Math.max(limit, 1), UNREAD_SUMMARY_MAX_PAGE_SIZE)
  const cap = getNotificationsWorkLimit('unread_count_cap')
  // Use the same primary as push delivery. A lagging replica could give stale data
  // a newer timestamp. The aggregate supplies an observation even for an empty page.
  const { rows } = await write(
    sql`/* getUnreadNotificationsSummary */
    SELECT counts.*, preview.*
    FROM (
      SELECT COUNT(*)::int AS unread_count,
        (EXTRACT(EPOCH FROM statement_timestamp()) * 1000000)::float8 AS unread_count_observed_at_us
      FROM (
        SELECT 1 FROM notifications
        WHERE user_id = ${userId} AND deleted_at IS NULL AND read_at IS NULL
          AND (community_invite_id IS NULL OR fn_community_invitation_names(user_id, community_invite_id) IS NOT NULL)
        LIMIT ${cap + 1}
      ) AS bounded_unread
    ) counts
    LEFT JOIN (
      SELECT
        id,
        user_id,
        entity_type,
        kind,
        COALESCE(fn_community_invitation_names(user_id, community_invite_id), params) AS params,
        post_id,
        rss_feed_item_id,
        actor_user_id,
        sent_by_id,
        moderation_report_id,
        review_dispute_id,
        user_warning_id,
        moderation_appeal_id,
        conversation_id,
        community_id,
        community_application_id,
        household_id,
        copyright_notice_id,
        copyright_notice_delivery_work_item_id,
        top_post_id,
        event_key,
        target_path,
        fn_notification_target_entity(entity_type, community_id, household_id) AS target_entity,
        target_intent,
        read_at,
        pushed_at,
        deleted_at,
        created_at,
        updated_at
      FROM notifications
      WHERE user_id = ${userId}
        AND deleted_at IS NULL
        AND read_at IS NULL
        AND (community_invite_id IS NULL OR fn_community_invitation_names(user_id, community_invite_id) IS NOT NULL)
      ORDER BY id DESC
      LIMIT ${safeLimit}
    ) preview ON true
    ORDER BY preview.id DESC
  `,
    options,
  )

  const preview = rows.filter(row => row.id !== null)
  const notifications = Object.fromEntries(
    preview.map(row => {
      const notification = mapNotificationRow(row as Record<string, unknown>)
      return [notification.id, notification]
    }),
  )
  const rawCount = rows[0]!.unread_count as number

  return {
    poll_interval_seconds: getNotificationsWorkLimit('unread_poll_interval_seconds'),
    unread_count_observed_at_us: rows[0]!.unread_count_observed_at_us as number,
    unread_count: Math.min(rawCount, cap),
    unread_count_capped: rawCount > cap,
    results: preview.map(row => ({
      __entity_type: 'notification',
      id: row.id as string,
      read_at: (row.read_at as Date | null) ?? null,
    })),
    notifications,
    ...(await hydrateNotifications(userId, Object.values(notifications), options)),
  }
}
