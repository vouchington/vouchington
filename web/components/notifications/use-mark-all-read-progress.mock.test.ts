import { act, renderHook } from '@testing-library/react'
import { toast } from 'sonner'
import { describe, expect, it, vi } from 'vitest'
import { getPaginatedPage } from '@/lib/api/client'
import { getMyUnreadNotificationsSummaryClient } from '@/lib/api/client/my'
import type {
  NotificationsResponseBody,
  NotificationsUnreadSummaryResponseBody,
} from '@/types/api-responses'
import { EMPTY_NOTIFICATION_HYDRATION } from './empty-notification-hydration'
import { useMarkAllReadProgress } from './use-mark-all-read-progress'

vi.mock(
  import('sonner'),
  () => ({ toast: { error: vi.fn<VitestLooseMock>() } }) as unknown as typeof import('sonner'),
)
vi.mock(import('@/lib/api/client'), () => ({ getPaginatedPage: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/client/my'), () => ({
  getMyUnreadNotificationsSummaryClient: vi.fn<VitestLooseMock>(),
}))

const page: NotificationsResponseBody = {
  results: [],
  notifications: {},
  ...EMPTY_NOTIFICATION_HYDRATION,
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}
const summary = (unread_count: number): NotificationsUnreadSummaryResponseBody => ({
  unread_count,
  poll_interval_seconds: 60,
  unread_count_observed_at_us: 1,
  unread_count_capped: false,
  results: [],
  notifications: {},
  ...EMPTY_NOTIFICATION_HYDRATION,
})

describe('useMarkAllReadProgress', () => {
  it('revalidates one page on request, visibility, and focus until unread count reaches zero', async () => {
    const resetToFirstPage = vi.fn<(page: NotificationsResponseBody) => void>()
    const refreshedPage = { ...page, page_info: { ...page.page_info, end_cursor: 'fresh' } }
    vi.mocked(getPaginatedPage)
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce(refreshedPage)
      .mockResolvedValueOnce(refreshedPage)
    vi.mocked(getMyUnreadNotificationsSummaryClient)
      .mockResolvedValueOnce(summary(1))
      .mockResolvedValueOnce(summary(1))
      .mockResolvedValueOnce(summary(0))

    const { result } = renderHook(() => useMarkAllReadProgress('user-1', resetToFirstPage))
    act(() => result.current.setReadAllPending(true))
    await act(async () => {
      await result.current.refreshReadState()
    })
    expect(result.current.readAllPending).toBe(true)
    expect(result.current.refreshingReadState).toBe(false)
    expect(resetToFirstPage).toHaveBeenCalledWith(page)

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current.readAllPending).toBe(true)

    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(result.current.readAllPending).toBe(false)
    expect(resetToFirstPage).toHaveBeenLastCalledWith(refreshedPage)
    expect(getPaginatedPage).toHaveBeenCalledTimes(3)
    expect(getPaginatedPage).toHaveBeenCalledWith('/api/v1/my/notifications', {})
    expect(getMyUnreadNotificationsSummaryClient).toHaveBeenCalledTimes(3)
    window.dispatchEvent(new Event('focus'))
    expect(getPaginatedPage).toHaveBeenCalledTimes(3)
  })

  it('toasts the fallback when revalidating the read state fails', async () => {
    vi.mocked(getPaginatedPage).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { result } = renderHook(() => useMarkAllReadProgress('user-1', vi.fn<VitestLooseMock>()))
    await act(async () => {
      await result.current.refreshReadState()
    })
    expect(toast.error).toHaveBeenCalledWith('Failed to load notifications.')
  })
})
