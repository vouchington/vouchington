import type { NotificationsUnreadSummaryResponseBody } from '@/types/api-responses'

export function removeNotification(
  summary: NotificationsUnreadSummaryResponseBody,
  notificationId: string,
): NotificationsUnreadSummaryResponseBody {
  const results = summary.results.filter(result => result.id !== notificationId)
  return {
    ...summary,
    results,
    notifications: Object.fromEntries(
      Object.entries(summary.notifications).filter(([id]) => id !== notificationId),
    ),
  }
}

// Deletes are queued. Keep the estimate local until the next observed count.
export function previewAfterDeletion(
  current: NotificationsUnreadSummaryResponseBody,
  notificationId: string,
): NotificationsUnreadSummaryResponseBody {
  // When the preview holds every unread row, an absent id cannot reduce its count.
  if (
    !current.unread_count_capped &&
    current.results.length === current.unread_count &&
    !current.results.some(row => row.id === notificationId)
  )
    return current
  const summary = removeNotification(current, notificationId)
  return {
    ...summary,
    unread_count: Math.max(
      summary.unread_count_capped ? Math.max(1, summary.results.length) : 0,
      summary.unread_count - 1,
    ),
  }
}
