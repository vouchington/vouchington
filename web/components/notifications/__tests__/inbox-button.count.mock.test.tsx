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

describe('InboxButton with an exact unread count', () => {
  beforeEach(() => {
    api.markMyNotificationRead.mockReset().mockResolvedValue({
      unread_count: 1,
      unread_count_capped: false,
      unread_count_observed_at_us: 2,
    })
    api.deleteMyNotification.mockReset().mockResolvedValue(undefined)
    api.getMyUnreadNotificationsSummaryClient
      .mockReset()
      .mockResolvedValue(
        referralClickInboxSummary(notificationId, { unread_count: 2, unread_count_capped: false }),
      )
  })

  it('decrements the count after a queued delete without refetching the row back', async () => {
    render(<InboxButton userId='count-viewer' />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
    expect(await screen.findByRole('button', { name: 'Open inbox, 1 unread' })).toBeInTheDocument()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('clears the badge on the last deletion', async () => {
    api.getMyUnreadNotificationsSummaryClient.mockResolvedValue(
      referralClickInboxSummary(notificationId, { unread_count: 1, unread_count_capped: false }),
    )
    render(<InboxButton userId='count-viewer' />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete notification' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Delete notification' })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: 'Open inbox' })).toBeInTheDocument()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('keeps the badge and mark-all after deleting a full page listed with more unread', async () => {
    const ids = Array.from({ length: 10 }, (_, index) => `notif-page-${index}`)
    api.getMyUnreadNotificationsSummaryClient.mockResolvedValue(
      referralClickInboxSummary(ids, { unread_count: 11, unread_count_capped: false }),
    )
    render(<InboxButton userId='count-viewer' />)
    const deleteButtons = () => screen.queryAllByRole('button', { name: 'Delete notification' })
    await waitFor(() => expect(deleteButtons()).toHaveLength(ids.length))
    for (let remaining = ids.length; remaining > 0; remaining -= 1) {
      fireEvent.click(deleteButtons()[0]!)
      await waitFor(() => expect(deleteButtons()).toHaveLength(remaining - 1))
    }
    expect(screen.getByRole('button', { name: 'Open inbox, 1 unread' })).toBeInTheDocument()
    expect(screen.getByText('Mark all as read').closest('button')).toBeEnabled()
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })

  it('decrements the count after marking a notification read without refetching from a replica', async () => {
    render(<InboxButton userId='count-viewer' />)
    fireEvent.click(await screen.findByText('Someone clicked your referral link'))
    expect(await screen.findByRole('button', { name: 'Open inbox, 1 unread' })).toBeInTheDocument()
    expect(api.markMyNotificationRead).toHaveBeenCalledWith(notificationId)
    expect(api.getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(1)
  })
})
