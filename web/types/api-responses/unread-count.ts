export interface UnreadCount {
  /** Exact up to the configured cap; capped reports a larger backlog as the cap. */
  unread_count: number
  unread_count_capped: boolean
  unread_count_observed_at_us: number
}

export interface MarkAllNotificationsReadResponseBody extends UnreadCount {
  success: true
  marked_read: number
  has_more: boolean
}
