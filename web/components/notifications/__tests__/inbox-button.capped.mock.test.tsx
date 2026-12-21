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
    api.markMyNotificationRead.mockReset().mockResolvedValue({
      unread_count: 1,
      unread_count_capped: true,
      unread_count_observed_at_us: 2,
    })
    api.deleteMyNotification.mockReset().mockResolvedValue(undefined)
    api.getMyUnreadNotificationsSummaryClient
      .mockReset()
      .mockResolvedValue(
        referralClickInboxSummary(notificationId, { unread_count: 2, unread_count_capped: true }),
      )
  })

  it('lowers the bound after a queued delete without refetching the row back', async () => {
    render(<InboxButton userId='capped-viewer' />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
    expect(
      await screen.findByRole('button', { name: 'Open inbox, 1 or more unread' }),
    ).toBeInTheDocument()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('never lets a capped count fall to an empty inbox', async () => {
    api.getMyUnreadNotificationsSummaryClient.mockResolvedValue(
      referralClickInboxSummary(notificationId, { unread_count: 1, unread_count_capped: true }),
    )
    render(<InboxButton userId='capped-viewer' />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
    // The page is now empty, but more than zero unread may remain past it.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Delete notification' })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'Open inbox, 1 or more unread' })).toBeInTheDocument()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('keeps the badge and mark-all after deleting a full page listed past a lower cap', async () => {
    const ids = Array.from({ length: 10 }, (_, index) => `notif-page-${index}`)
    api.getMyUnreadNotificationsSummaryClient.mockResolvedValue(
      referralClickInboxSummary(ids, { unread_count: 2, unread_count_capped: true }),
    )
    render(<InboxButton userId='capped-viewer' />)
    const deleteButtons = () => screen.queryAllByRole('button', { name: 'Delete notification' })
    await waitFor(() => expect(deleteButtons()).toHaveLength(ids.length))
    for (let remaining = ids.length; remaining > 0; remaining -= 1) {
      fireEvent.click(deleteButtons()[0]!)
      await waitFor(() => expect(deleteButtons()).toHaveLength(remaining - 1))
    }
    expect(screen.getByRole('button', { name: 'Open inbox, 1 or more unread' })).toBeInTheDocument()
    expect(screen.getByText('Mark all as read').closest('button')).toBeEnabled()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('lowers the bound after marking a notification read without refetching from a replica', async () => {
    render(<InboxButton userId='capped-viewer' />)
    fireEvent.click(await screen.findByText('Someone clicked your referral link'))
    expect(
      await screen.findByRole('button', { name: 'Open inbox, 1 or more unread' }),
    ).toBeInTheDocument()
    expect(api.markMyNotificationRead).toHaveBeenCalledWith(notificationId)
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })
})
