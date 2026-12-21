import type { UnreadCount } from '@/types/api-responses'

export function unreadEventName(userId: string) {
  return `voucha:unread:${userId}`
}

export function reportUnreadCount(userId: string, detail: UnreadCount) {
  window.dispatchEvent(new CustomEvent(unreadEventName(userId), { detail }))
}
