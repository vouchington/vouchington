// API-facing entity types — canonical definitions live in @voucha/types/entities/notification
export type {
  Notification,
  NotificationActor,
  NotificationCommunity,
  NotificationCopyrightNotice,
  NotificationHydration,
  NotificationPost,
  NotificationResult,
  NotificationRssFeedItem,
  WebPushSubscriptionRecord,
} from '@voucha/types/entities/notification'
import type {
  Notification,
  NotificationHydration,
  NotificationResult,
} from '@voucha/types/entities/notification'
import type { PageInfo } from '@voucha/types/pagination'

export type NotificationsResponseBody = NotificationHydration & {
  results: NotificationResult[]
  notifications: Record<string, Notification>
  page_info: PageInfo
}

export type NotificationsUnreadSummaryResponseBody = NotificationHydration & {
  poll_interval_seconds: number
  /** Exact up to the configured cap; capped reports a larger backlog as the cap. */
  unread_count: number
  unread_count_observed_at_us: number
  unread_count_capped: boolean
  results: NotificationResult[]
  notifications: Record<string, Notification>
}
