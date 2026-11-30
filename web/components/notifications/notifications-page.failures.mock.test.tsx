import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EMPTY_NOTIFICATION_HYDRATION } from './empty-notification-hydration'
import { NotificationsPage } from './notifications-page'
import { getPaginatedPage } from '@/lib/api/client'

type OpenNotification = (notification: { id: string }) => void
type NotificationListProps = Parameters<typeof import('./notification-list').NotificationList>[0]

const mockReceiveLoadMore = vi.fn<VitestLooseMock>()

const {
  mockMarkAllMyNotificationsRead,
  mockGetMyUnreadNotificationsSummaryClient,
  mockMarkMyNotificationReadKeepalive,
  mockDeleteMyNotification,
  mockCreateMyWebPushSubscription,
  mockDeleteMyWebPushSubscription,
} = vi.hoisted(() => ({
  mockMarkAllMyNotificationsRead: vi.fn<VitestLooseMock>(),
  mockGetMyUnreadNotificationsSummaryClient: vi.fn<VitestLooseMock>(),
  mockMarkMyNotificationReadKeepalive: vi.fn<VitestLooseMock>(),
  mockDeleteMyNotification: vi.fn<VitestLooseMock>(),
  mockCreateMyWebPushSubscription: vi.fn<VitestLooseMock>(),
  mockDeleteMyWebPushSubscription: vi.fn<VitestLooseMock>(),
}))

const { mockToastError } = vi.hoisted(() => ({ mockToastError: vi.fn<VitestLooseMock>() }))
vi.mock(
  import('sonner'),
  () => ({ toast: { error: mockToastError } }) as unknown as typeof import('sonner'),
)

const { mockCaptureException, mockReceiveOpenNotification } = vi.hoisted(() => ({
  mockCaptureException: vi.fn<VitestLooseMock>(),
  mockReceiveOpenNotification: vi.fn<VitestLooseMock>(),
}))
const { mockNavigateToTarget, mockResolveNotificationTarget } = vi.hoisted(() => ({
  mockNavigateToTarget: vi.fn<VitestLooseMock>(),
  mockResolveNotificationTarget: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@sentry/nextjs'), () => ({ captureException: mockCaptureException }))
vi.mock(import('./utils'), () => ({
  navigateToTarget: mockNavigateToTarget,
  resolveNotificationTarget: mockResolveNotificationTarget,
}))

vi.mock(import('@/components/shared/infinite-scroll'), () => ({
  InfiniteScroll: ({
    children,
    onLoadMore,
  }: {
    children: React.ReactNode
    hasNextPage: boolean
    endCursor: string | null
    onLoadMore: () => Promise<void | boolean>
    resetKey?: unknown
  }) => {
    mockReceiveLoadMore(onLoadMore)
    return <div>{children}</div>
  },
}))

vi.mock(import('@/lib/api/client'), () => ({
  getPaginatedPage: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/my'), () => ({
  markAllMyNotificationsRead: mockMarkAllMyNotificationsRead,
  getMyUnreadNotificationsSummaryClient: mockGetMyUnreadNotificationsSummaryClient,
  markMyNotificationReadKeepalive: mockMarkMyNotificationReadKeepalive,
  deleteMyNotification: mockDeleteMyNotification,
  createMyWebPushSubscription: mockCreateMyWebPushSubscription,
  deleteMyWebPushSubscription: mockDeleteMyWebPushSubscription,
}))

vi.mock(import('./notification-list'), () => ({
  NotificationList: ({ notifications, onDelete, onOpen }: NotificationListProps) => {
    mockReceiveOpenNotification(onOpen)
    return (
      <div>
        {notifications.results.map(({ id }) => {
          const notification = notifications.notifications[id]!
          return (
            <div key={id}>
              <span>{notification.kind}</span>
              <button
                type='button'
                onClick={() => onOpen(notification)}
              >
                Open notification
              </button>
              <button
                type='button'
                onClick={() => onDelete(id)}
              >
                Delete notification
              </button>
            </div>
          )
        })}
      </div>
    )
  },
}))

describe('notifications-page failures', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockMarkAllMyNotificationsRead.mockReset()
    mockGetMyUnreadNotificationsSummaryClient.mockReset()
    mockMarkMyNotificationReadKeepalive.mockReset()
    mockMarkMyNotificationReadKeepalive.mockResolvedValue(undefined)
    mockDeleteMyNotification.mockReset()
    mockCreateMyWebPushSubscription.mockReset()
    mockDeleteMyWebPushSubscription.mockReset()
    mockNavigateToTarget.mockReset()
    mockResolveNotificationTarget.mockReset()
    mockResolveNotificationTarget.mockReturnValue('/discussion/root-post/comment/p1')
  })

  describe('NotificationsPage', () => {
    const initialNotifications = {
      results: [{ __entity_type: 'notification' as const, id: 'n1', read_at: null }],
      notifications: {
        n1: {
          __entity_type: 'notification' as const,
          id: 'n1',
          user_id: 'u1',
          entity_type: 'post' as const,
          post_id: 'p1',
          rss_feed_item_id: null,
          actor_user_id: null,
          moderation_report_id: null,
          review_dispute_id: null,
          user_warning_id: null,
          copyright_notice_id: null,
          conversation_id: null,
          community_id: null,
          household_id: null,
          event_key: null,
          kind: 'post_reply' as const,
          params: {},
          top_post_id: null,
          community_application_id: null,
          moderation_appeal_id: null,
          copyright_notice_delivery_work_item_id: null,
          sent_by_id: null,
          target_path: '/discussion/root-post/comment/p1',
          target_entity: null,
          target_intent: null,
          read_at: null,
          pushed_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      },
      ...EMPTY_NOTIFICATION_HYDRATION,
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    }

    it('reports a failed delete', async () => {
      mockDeleteMyNotification.mockRejectedValue(new TypeError('Failed to fetch'))
      render(
        <NotificationsPage
          initialNotifications={initialNotifications}
          initialSubscriptions={[]}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Delete notification' }))
      await waitFor(() =>
        expect(mockToastError).toHaveBeenCalledWith('Failed to delete notification.'),
      )
    })

    it('reports a failed mark all as read', async () => {
      mockMarkAllMyNotificationsRead.mockRejectedValue(new TypeError('Failed to fetch'))
      render(
        <NotificationsPage
          initialNotifications={initialNotifications}
          initialSubscriptions={[]}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }))
      await waitFor(() =>
        expect(mockToastError).toHaveBeenCalledWith('Failed to mark notifications as read.'),
      )
    })
  })
})
