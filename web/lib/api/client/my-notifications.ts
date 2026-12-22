'use client'
import { isUnreadCount } from '@/lib/unread-count'
import { clientApi } from './instance'
import { authRecoveryFetch } from './auth-recovery-fetch'
import type {
  NotificationsUnreadSummaryResponseBody,
  MarkAllNotificationsReadResponseBody,
  UnreadCount,
  WebPushSubscriptionResponseBody,
  WebPushSubscriptionsResponseBody,
} from '@/types/api-responses'

export function getMyUnreadNotificationsSummaryClient(
  signal?: AbortSignal,
): Promise<NotificationsUnreadSummaryResponseBody> {
  return clientApi.get<NotificationsUnreadSummaryResponseBody>('/api/v1/my/notifications/unread', {
    signal: signal ?? AbortSignal.timeout(10000),
  })
}
export function markMyNotificationRead(notificationId: string): Promise<UnreadCount> {
  return clientApi.patch<UnreadCount>(`/api/v1/my/notifications/${notificationId}`, {
    is_read: true,
  })
}
export async function markMyNotificationReadKeepalive(
  notificationId: string,
): Promise<UnreadCount> {
  const response = await authRecoveryFetch(`/api/v1/my/notifications/${notificationId}`, {
    method: 'PATCH',
    body: JSON.stringify({ is_read: true }),
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    keepalive: true,
  })
  if (!response.ok) {
    throw new Error(`Notification read receipt failed (${response.status})`)
  }
  const receipt: unknown = await response.json()
  if (!isUnreadCount(receipt)) throw new Error('Invalid notification read receipt')
  return receipt
}
export function markAllMyNotificationsRead(): Promise<MarkAllNotificationsReadResponseBody> {
  return clientApi.post<MarkAllNotificationsReadResponseBody>(
    '/api/v1/my/notifications/read-all',
    {},
  )
}
export function deleteMyNotification(notificationId: string): Promise<void> {
  return clientApi.delete(`/api/v1/my/notifications/${notificationId}`)
}
interface WebPushSubscriptionInput {
  endpoint: string
  p256dh: string
  auth: string
  expiration_time_ms?: number | null
  user_agent?: string
}
export function createMyWebPushSubscription(
  body: WebPushSubscriptionInput,
): Promise<WebPushSubscriptionResponseBody> {
  return clientApi.post<WebPushSubscriptionResponseBody>(
    '/api/v1/my/notifications/push-subscriptions',
    body,
  )
}
export function getMyWebPushSubscriptionsClient(options?: {
  after?: string
  limit?: number
}): Promise<WebPushSubscriptionsResponseBody> {
  return clientApi.get<WebPushSubscriptionsResponseBody>(
    '/api/v1/my/notifications/push-subscriptions',
    { searchParams: options },
  )
}
export function deleteMyWebPushSubscription(subscriptionId: string): Promise<void> {
  return clientApi.delete(`/api/v1/my/notifications/push-subscriptions/${subscriptionId}`)
}
