import '@/test-helpers/components/notifications/inbox-button-ui.mock-support'
import { referralClickInboxSummary } from '@/test-helpers/components/notifications/inbox-summary-fixture'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { InboxButton } from '../inbox-button'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

const api = vi.hoisted(() => ({
  getMyUnreadNotificationsSummaryClient: vi.fn<VitestLooseMock>(),
  markAllMyNotificationsRead: vi.fn<VitestLooseMock>(),
  markMyNotificationRead: vi.fn<VitestLooseMock>(),
  deleteMyNotification: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/my'), () => api)

const notificationId = 'notif-capped'

describe('InboxButton with a capped unread count', () => {
  beforeEach(() => {
    api.markMyNotificationRead.mockReset().mockResolvedValue(undefined)
    api.deleteMyNotification.mockReset().mockResolvedValue(undefined)
    api.getMyUnreadNotificationsSummaryClient
      .mockReset()
      .mockResolvedValue(
        referralClickInboxSummary(notificationId, { unread_count: 2, unread_count_capped: true }),
      )
  })

  it('lowers the bound after a queued delete without refetching the row back', async () => {
    render(<InboxButton />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
    expect(await screen.findByRole('button', { name: 'Open inbox, 1+ unread' })).toBeInTheDocument()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('never lets a capped count fall to an empty inbox', async () => {
    api.getMyUnreadNotificationsSummaryClient.mockResolvedValue(
      referralClickInboxSummary(notificationId, { unread_count: 1, unread_count_capped: true }),
    )
    render(<InboxButton />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
    // The page is now empty, but more than zero unread may remain past it.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Delete notification' })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'Open inbox, 1+ unread' })).toBeInTheDocument()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('refetches the count after marking a notification read', async () => {
    render(<InboxButton />)
    fireEvent.click(await screen.findByText('Someone clicked your referral link'))
    await waitFor(() => expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(2))
    expect(api.markMyNotificationRead).toHaveBeenCalledWith(notificationId)
  })
})
