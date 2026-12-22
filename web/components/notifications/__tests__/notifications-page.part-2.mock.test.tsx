import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EMPTY_NOTIFICATION_HYDRATION } from '../empty-notification-hydration'
import { NotificationsPage } from '../notifications-page'

const { mockToastError, mockDelete, mockMarkAll } = vi.hoisted(() => ({
  mockToastError: vi.fn<VitestLooseMock>(),
  mockDelete: vi.fn<VitestLooseMock>(),
  mockMarkAll: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('sonner'),
  () => ({ toast: { error: mockToastError } }) as unknown as typeof import('sonner'),
)
vi.mock(import('@/lib/api/client/my'), () => ({
  markAllMyNotificationsRead: mockMarkAll,
  getMyUnreadNotificationsSummaryClient: vi.fn<VitestLooseMock>(),
  markMyNotificationReadKeepalive: vi.fn<VitestLooseMock>(),
  deleteMyNotification: mockDelete,
  createMyWebPushSubscription: vi.fn<VitestLooseMock>(),
  deleteMyWebPushSubscription: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/shared/infinite-scroll'), () => ({
  InfiniteScroll: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock(import('../notification-list'), () => ({
  NotificationList: ({ onDelete }: { onDelete: (id: string) => void }) => (
    <button
      type='button'
      onClick={() => onDelete('n1')}
    >
      Delete notification
    </button>
  ),
}))

const emptyPage = {
  results: [{ __entity_type: 'notification' as const, id: 'n1', read_at: null }],
  notifications: {},
  ...EMPTY_NOTIFICATION_HYDRATION,
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}

function renderPage() {
  render(
    <NotificationsPage
      userId='user-1'
      initialNotifications={emptyPage}
      initialSubscriptions={[]}
    />,
  )
}

describe('NotificationsPage failures', () => {
  it('reports a failed delete with the fallback', async () => {
    mockDelete.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: 'Delete notification' }))

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith('Failed to delete notification.'),
    )
  })

  it('reports a failed mark all as read with the fallback', async () => {
    mockMarkAll.mockRejectedValue(new TypeError('Failed to fetch'))
    renderPage()

    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }))

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith('Failed to mark notifications as read.'),
    )
  })
})
