import { ClientRequest } from '@vouchington/api-client'
import type { NotificationsUnreadSummaryResponseBody } from '@/types/api-responses'
import { inboxUnreadFixture } from '@/storybook/mocks/inbox-unread-fixture'

let inboxView: NotificationsUnreadSummaryResponseBody | undefined
const previousPost = ClientRequest.prototype.post
const previousPatch = ClientRequest.prototype.patch
const previousDelete = ClientRequest.prototype.delete

export function setInboxFixture(): void {
  inboxView = inboxUnreadFixture()
}

export function clearInboxFixture(): void {
  inboxView = undefined
}

export function getInboxFixture(): NotificationsUnreadSummaryResponseBody | undefined {
  return inboxView
}

function forgetNotification(id: string): void {
  if (!inboxView) return
  const results = inboxView.results.filter(result => result.id !== id)
  inboxView = {
    ...inboxView,
    results,
    notifications: Object.fromEntries(
      Object.entries(inboxView.notifications).filter(([notificationId]) => notificationId !== id),
    ),
    unread_count: results.length,
    unread_count_capped: false,
    unread_count_observed_at_us: inboxView.unread_count_observed_at_us + 1,
  }
}

function isNotification(endpoint: string): boolean {
  return /^\/api\/v1\/my\/notifications\/[^/]+$/.test(endpoint)
}

ClientRequest.prototype.post = function storybookInboxPost<T>(
  endpoint: string,
  body?: unknown,
  options?: Parameters<ClientRequest['post']>[2],
): Promise<T> {
  if (inboxView && endpoint === '/api/v1/my/notifications/read-all') {
    inboxView = {
      ...inboxView,
      unread_count: 0,
      unread_count_capped: false,
      unread_count_observed_at_us: inboxView.unread_count_observed_at_us + 1,
      results: [],
      notifications: {},
    }
    return Promise.resolve({ ...inboxView, success: true, marked_read: 1, has_more: false } as T)
  }
  return previousPost.call(this, endpoint, body, options) as Promise<T>
}

ClientRequest.prototype.patch = function storybookInboxPatch<T>(
  endpoint: string,
  body?: unknown,
  options?: Parameters<ClientRequest['patch']>[2],
): Promise<T> {
  if (inboxView && isNotification(endpoint)) {
    const id = endpoint.split('/').pop()
    if (id) forgetNotification(id)
    return Promise.resolve(inboxView as T)
  }
  return previousPatch.call(this, endpoint, body, options) as Promise<T>
}

ClientRequest.prototype.delete = function storybookInboxDelete<T>(
  endpoint: string,
  options?: Parameters<ClientRequest['delete']>[1],
): Promise<T> {
  if (inboxView && isNotification(endpoint)) {
    const id = endpoint.split('/').pop()
    if (id) forgetNotification(id)
    return Promise.resolve(undefined as T)
  }
  return previousDelete.call(this, endpoint, options) as Promise<T>
}
