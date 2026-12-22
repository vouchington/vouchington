import type { UnreadCount } from '@/types/api-responses'

export function isUnreadCount(value: unknown): value is UnreadCount {
  return (
    typeof value === 'object' &&
    value !== null &&
    'unread_count' in value &&
    typeof value.unread_count === 'number' &&
    Number.isSafeInteger(value.unread_count) &&
    value.unread_count >= 0 &&
    'unread_count_capped' in value &&
    typeof value.unread_count_capped === 'boolean' &&
    'unread_count_observed_at_us' in value &&
    typeof value.unread_count_observed_at_us === 'number' &&
    Number.isSafeInteger(value.unread_count_observed_at_us) &&
    value.unread_count_observed_at_us > 0
  )
}
