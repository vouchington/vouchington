import '@/test-helpers/components/notifications/inbox-button-ui.mock-support'
import { EMPTY_NOTIFICATION_HYDRATION } from '@/components/notifications/empty-notification-hydration'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { ApiError } from '@vouchington/api-client'
import { InboxButton } from './inbox-button'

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

const emptySummary = {
  unread_count: 0,
  results: [],
  notifications: {},
  ...EMPTY_NOTIFICATION_HYDRATION,
}

const notificationId = 'notif-1'
const summaryWithNotification = {
  unread_count: 1,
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

describe('inbox-button', () => {
  beforeEach(() => {
    mockGetMyUnreadNotificationsSummaryClient.mockReset()
    mockPush.mockReset()
    mockMarkMyNotificationRead.mockReset()
    mockDeleteMyNotification.mockReset()
    mockMarkMyNotificationRead.mockResolvedValue(undefined)
    mockDeleteMyNotification.mockResolvedValue(undefined)
    mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(emptySummary)
  })

  describe('InboxButton', () => {
    it('renders bell button with accessible label', () => {
      render(<InboxButton />)
      expect(screen.getByRole('button', { name: 'Open inbox' })).toBeInTheDocument()
    })

    it('shows unread count badge when count > 0', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue({
        ...emptySummary,
        unread_count: 2,
      })
      render(<InboxButton />)

      await waitFor(() => {
        expect(screen.getByText('2')).toBeInTheDocument()
      })
    })

    it('includes the visible unread badge in the inbox button accessible name', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue({
        ...emptySummary,
        unread_count: 2,
      })
      render(<InboxButton />)

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Open inbox, 2 unread' })).toBeInTheDocument()
      })
    })

    it('includes the capped 9+ badge in the inbox button accessible name', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue({
        ...emptySummary,
        unread_count: 15,
      })
      render(<InboxButton />)

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Open inbox, 9+ unread' })).toBeInTheDocument()
      })
    })

    it('shows 9+ when unread count exceeds 9', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue({
        ...emptySummary,
        unread_count: 15,
      })
      render(<InboxButton />)

      await waitFor(() => {
        expect(screen.getByText('9+')).toBeInTheDocument()
      })
    })

    it('does not show badge when unread count is 0', () => {
      render(<InboxButton />)
      expect(screen.queryByText('0')).not.toBeInTheDocument()
    })

    it('skips result entry when notifications dict is missing the id (L77-78)', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue({
        unread_count: 1,
        results: [{ id: 'missing-id' }],
        notifications: {},
      })
      render(<InboxButton />)
      await waitFor(() => {
        expect(mockGetMyUnreadNotificationsSummaryClient).toHaveBeenCalled()
      })
      expect(screen.queryByRole('button', { name: 'Delete notification' })).not.toBeInTheDocument()
    })

    it('calls handleClickNotification when notification row is clicked (L90)', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(summaryWithNotification)
      render(<InboxButton />)
      await waitFor(() => {
        expect(screen.getByText('Someone clicked your referral link')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByText('Someone clicked your referral link'))
      await waitFor(() => {
        expect(mockMarkMyNotificationRead).toHaveBeenCalledWith(notificationId)
      })
      expect(mockPush).toHaveBeenCalledWith('/my/referrals')
    })

    it('opens the target for a suspended account without recording the read', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(summaryWithNotification)
      mockMarkMyNotificationRead.mockRejectedValue(
        new ApiError('Account suspended', 403, { code: 'ACCOUNT_SUSPENDED' }),
      )
      vi.mocked(toast.error).mockClear()
      render(<InboxButton />)
      await waitFor(() => {
        expect(screen.getByText('1')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Someone clicked your referral link'))

      await waitFor(() => {
        expect(mockPush).toHaveBeenCalledWith('/my/referrals')
      })
      expect(mockMarkMyNotificationRead).toHaveBeenCalledWith(notificationId)
      expect(toast.error).not.toHaveBeenCalled()
      expect(screen.getByText('1')).toBeInTheDocument()
    })

    it('stays on the inbox when marking a notification read fails for another reason', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(summaryWithNotification)
      mockMarkMyNotificationRead.mockRejectedValue(new Error('offline'))
      vi.mocked(toast.error).mockClear()
      render(<InboxButton />)
      await waitFor(() => {
        expect(screen.getByText('Someone clicked your referral link')).toBeInTheDocument()
      })

      fireEvent.click(screen.getByText('Someone clicked your referral link'))

      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith('Failed to open notification.')
      })
      expect(mockPush).not.toHaveBeenCalled()
      expect(screen.getByText('1')).toBeInTheDocument()
    })

    it('calls handleDeleteNotification when delete button is clicked (L114)', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(summaryWithNotification)
      render(<InboxButton />)
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Delete notification' })).toBeInTheDocument()
      })
      const deleteButton = screen.getByRole('button', { name: 'Delete notification' })
      expect(deleteButton).toContainElement(screen.getByTestId('notification-dismiss-icon'))
      fireEvent.click(deleteButton)
      await waitFor(() => {
        expect(mockDeleteMyNotification).toHaveBeenCalledWith(notificationId)
      })
    })

    it('refetches a capped count after a delete instead of keeping the stale lower bound', async () => {
      const capped = { ...summaryWithNotification, unread_count: 2, unread_count_capped: true }
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValueOnce(capped)
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(emptySummary)
      render(<InboxButton />)
      fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
      expect(await screen.findByRole('button', { name: 'Open inbox' })).toBeInTheDocument()
      expect(mockGetMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(2)
    })

    it('reports a failed delete', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(summaryWithNotification)
      mockDeleteMyNotification.mockRejectedValue(new TypeError('Failed to fetch'))
      vi.mocked(toast.error).mockClear()
      render(<InboxButton />)
      fireEvent.click(screen.getByRole('button', { name: 'Open inbox' }))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Delete notification' })).toBeInTheDocument()
      })
      fireEvent.click(screen.getByRole('button', { name: 'Delete notification' }))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith('Failed to delete notification.')
      })
    })

    it('reports a failed mark all as read', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValue(summaryWithNotification)
      mockMarkAllMyNotificationsRead.mockRejectedValue(new TypeError('Failed to fetch'))
      vi.mocked(toast.error).mockClear()
      render(<InboxButton />)
      await waitFor(() => {
        expect(screen.getByText('Mark all as read')).toBeInTheDocument()
      })
      fireEvent.click(screen.getByText('Mark all as read'))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith('Failed to mark notifications as read.')
      })
    })

    it('reports a failed inbox refresh after marking all as read', async () => {
      mockGetMyUnreadNotificationsSummaryClient.mockResolvedValueOnce(summaryWithNotification)
      mockMarkAllMyNotificationsRead.mockResolvedValue(undefined)
      vi.mocked(toast.error).mockClear()
      render(<InboxButton />)
      await waitFor(() => {
        expect(screen.getByText('Mark all as read')).toBeInTheDocument()
      })
      mockGetMyUnreadNotificationsSummaryClient.mockRejectedValue(new TypeError('Failed to fetch'))
      fireEvent.click(screen.getByText('Mark all as read'))
      await waitFor(() => {
        expect(toast.error).toHaveBeenCalledWith('Failed to load notifications.')
      })
    })

    it('navigates to /my/notifications when View all button is clicked (L131-132)', async () => {
      render(<InboxButton />)
      await waitFor(() => {
        expect(mockGetMyUnreadNotificationsSummaryClient).toHaveBeenCalled()
      })
      fireEvent.click(screen.getByText('View all notifications'))
      expect(mockPush).toHaveBeenCalledWith('/my/notifications')
    })
  })
})
