import '@/test-helpers/components/notifications/inbox-button-ui.mock-support'
import { EMPTY_NOTIFICATION_HYDRATION } from '@/components/notifications/empty-notification-hydration'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { InboxButton } from '../inbox-button'

const mockPush = vi.fn<VitestLooseMock>()

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: mockPush }),
    }) as unknown as typeof import('next/navigation'),
)

const {
  mockGetMyUnreadNotificationsSummaryClient,
  mockMarkMyNotificationRead,
  mockDeleteMyNotification,
  mockMarkAllMyNotificationsRead,
} = vi.hoisted(() => ({
  mockGetMyUnreadNotificationsSummaryClient: vi.fn<VitestLooseMock>(),
  mockMarkMyNotificationRead: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
  mockDeleteMyNotification: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
  mockMarkAllMyNotificationsRead: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/my'), () => ({
  getMyUnreadNotificationsSummaryClient: mockGetMyUnreadNotificationsSummaryClient,
  markAllMyNotificationsRead: mockMarkAllMyNotificationsRead,
  markMyNotificationRead: mockMarkMyNotificationRead,
  deleteMyNotification: mockDeleteMyNotification,
}))

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { success: vi.fn<VitestLooseMock>(), error: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)

vi.mock(
  import('@/components/shared/entity-action-icons'),
  () =>
    ({
      EntityActionIcons: {
        notificationDismiss: () => <svg data-testid='notification-dismiss-icon' />,
      },
    }) as unknown as typeof import('@/components/shared/entity-action-icons'),
)

const notificationId = 'notif-1'
const cappedSummary = {
  unread_count: 2,
  unread_count_capped: true,
  results: [{ id: notificationId }],
  ...EMPTY_NOTIFICATION_HYDRATION,
  notifications: {
    [notificationId]: {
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
  },
}

describe('InboxButton with a capped unread count', () => {
  beforeEach(() => {
    mockGetMyUnreadNotificationsSummaryClient.mockReset()
    mockMarkMyNotificationRead.mockReset().mockResolvedValue(undefined)
    mockDeleteMyNotification.mockReset().mockResolvedValue(undefined)
    mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(cappedSummary)
  })

  it('lowers the bound after a queued delete without refetching the row back', async () => {
    render(<InboxButton />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
    expect(await screen.findByRole('button', { name: 'Open inbox, 1+ unread' })).toBeInTheDocument()
    expect(mockGetMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('refetches the count after marking a notification read', async () => {
    render(<InboxButton />)
    fireEvent.click(await screen.findByText('Someone clicked your referral link'))
    await waitFor(() => expect(mockGetMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(2))
    expect(mockMarkMyNotificationRead).toHaveBeenCalledWith(notificationId)
  })
})
