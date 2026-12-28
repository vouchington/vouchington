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
  previewObservedAtUs: number,
): NotificationsUnreadSummaryResponseBody {
  // Count-only updates can replace the unread set without changing its size.
  if (
    previewObservedAtUs === current.unread_count_observed_at_us &&
    !current.unread_count_capped &&
    current.results.length === current.unread_count &&
    !current.results.some(row => row.id === notificationId)
  )
    return current
  if (!current.unread_count_capped && current.unread_count <= 1) {
    return { ...current, unread_count: 0, results: [], notifications: {} }
  }
  const summary = removeNotification(current, notificationId)
  return {
    ...summary,
    unread_count: Math.max(
      summary.unread_count_capped ? Math.max(1, summary.results.length) : 0,
      summary.unread_count - 1,
    ),
  }
}
