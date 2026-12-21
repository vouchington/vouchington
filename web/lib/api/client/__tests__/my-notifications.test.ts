import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getMyUnreadNotificationsSummaryClient,
  markMyNotificationReadKeepalive,
} from '../my-notifications'

describe('markMyNotificationReadKeepalive', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends a keepalive read receipt that can finish after navigation', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        unread_count: 0,
        unread_count_capped: false,
        unread_count_observed_at_us: 2,
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(markMyNotificationReadKeepalive('n1')).resolves.toEqual({
      unread_count: 0,
      unread_count_capped: false,
      unread_count_observed_at_us: 2,
    })

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/my/notifications/n1', {
      method: 'PATCH',
      body: JSON.stringify({ is_read: true }),
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      keepalive: true,
    })
  })

  it('rejects a bot challenge response for background reporting', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 403 })),
    )

    await expect(markMyNotificationReadKeepalive('n1')).rejects.toThrow(
      'Notification read receipt failed (403)',
    )
  })
})

describe('getMyUnreadNotificationsSummaryClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('keeps the poll cancellation signal through the authenticated GET', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        unread_count: 17,
        unread_count_observed_at_us: 1,
        unread_count_capped: false,
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    const summary = await getMyUnreadNotificationsSummaryClient(controller.signal)
    expect(summary.unread_count).toBe(17)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/my/notifications/unread',
      expect.objectContaining({ method: 'GET', signal: controller.signal }),
    )
    controller.abort()
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
  })

  it('sets a ten-second deadline for a manual refresh', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          unread_count: 0,
          unread_count_capped: false,
          unread_count_observed_at_us: 2,
        }),
      ),
    )
    await getMyUnreadNotificationsSummaryClient()
    expect(timeout).toHaveBeenCalledWith(10000)
  })
})
