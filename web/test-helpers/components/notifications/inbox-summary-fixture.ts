import { EMPTY_NOTIFICATION_HYDRATION } from '@/components/notifications/empty-notification-hydration'

/** An unread summary listing referral-click notifications, newest first, for inbox button tests. */
export function referralClickInboxSummary(
  notificationIds: string | readonly string[],
  counts: { unread_count: number; unread_count_capped: boolean },
) {
  const ids = typeof notificationIds === 'string' ? [notificationIds] : notificationIds
  return {
    poll_interval_seconds: 60,
    unread_count_observed_at_us: 1,
    ...counts,
    results: ids.map(id => ({ __entity_type: 'notification' as const, id, read_at: null })),
    ...EMPTY_NOTIFICATION_HYDRATION,
    notifications: Object.fromEntries(
      ids.map(notificationId => [
        notificationId,
        {
          __entity_type: 'notification' as const,
          id: notificationId,
          user_id: 'user-1',
          entity_type: 'referral_click' as const,
          kind: 'referral_click' as const,
          params: {},
          post_id: null,
          rss_feed_item_id: null,
          actor_user_id: null,
          target_path: '/my/referrals',
          read_at: null,
          pushed_at: null,
          created_at: '2024-01-01T00:00:00.000Z',
          updated_at: '2024-01-01T00:00:00.000Z',
        },
      ]),
    ),
  }
}
