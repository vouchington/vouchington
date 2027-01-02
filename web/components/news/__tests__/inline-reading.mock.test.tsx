import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import { authRecoveryFetch } from '@/lib/api/client/auth-recovery-fetch'
import { markRssItemsRead } from '@/lib/api/client/bookmarks'
import onError from '@/lib/on-error'
import { NearViewportMedia } from '@/components/rss-feed-items/near-viewport-media'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { useInlineReadBatches } from '../use-inline-read-batches'
import { useInlineReadTracking } from '../use-inline-read-tracking'

vi.mock(import('@/lib/api/client/auth-recovery-fetch'), () => ({
  authRecoveryFetch: vi.fn<typeof authRecoveryFetch>(),
}))
vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<typeof onError>() }))

describe('inline reading', () => {
  const observer = setupInfiniteScrollObserverHarness()
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('waits until media approaches the viewport, then keeps it mounted', () => {
    render(<NearViewportMedia video>Player</NearViewportMedia>)
    act(() => observer.triggerIntersection(false))
    expect(screen.queryByText('Player')).toBeNull()
    act(() => observer.triggerIntersection(true))
    expect(screen.getByText('Player')).toBeVisible()
    expect(observer.mockDisconnect).toHaveBeenCalled()
  })

  it('ignores a synthetic scroll past the end and releases the observer on removal', () => {
    const onRead = vi.fn<(id: string) => void>()
    const end = document.createElement('span')
    const { result, unmount } = renderHook(() => useInlineReadTracking(true, onRead))
    const detach = result.current('article', end)
    expect(observer.mockObserve).toHaveBeenCalledWith(end)
    observer.triggerIntersection(true, end, { bottom: 20, time: 1 })
    const wheel = new WheelEvent('wheel', { deltaY: 30 })
    window.dispatchEvent(wheel)
    observer.triggerIntersection(false, end, { bottom: -10, time: wheel.timeStamp + 1 })
    expect(onRead).not.toHaveBeenCalled()
    detach()
    expect(observer.mockUnobserve).toHaveBeenCalledWith(end)
    unmount()
    expect(observer.mockDisconnect).toHaveBeenCalledOnce()
  })

  it.each([
    { start: 'before tracking starts', enabledFirst: false },
    { start: 'while tracking runs', enabledFirst: true },
  ])(
    'marks an article added $start when its first report is already past the end',
    ({ enabledFirst }) => {
      const onRead = vi.fn<(id: string) => void>()
      const listen = vi.spyOn(window, 'addEventListener')
      const visible = document.createElement('span')
      const below = document.createElement('span')
      vi.spyOn(visible, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 10, 1))
      vi.spyOn(below, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, window.innerHeight, 10, 1),
      )
      const { result, rerender } = renderHook(
        ({ enabled }) => useInlineReadTracking(enabled, onRead),
        { initialProps: { enabled: enabledFirst } },
      )
      result.current('visible', visible)
      result.current('below', below)
      rerender({ enabled: true })
      // The hook ignores untrusted events, and jsdom cannot dispatch a trusted one.
      const wheel = listen.mock.calls.find(([type]) => type === 'wheel')?.[1]
      if (typeof wheel !== 'function') throw new Error('No wheel listener was registered')
      wheel({ isTrusted: true, timeStamp: 1, deltaY: 180, ctrlKey: false } as WheelEvent)
      observer.triggerIntersection(false, below, { bottom: -80, time: 2 })
      observer.triggerIntersection(false, visible, { bottom: -80, time: 2 })
      expect(onRead.mock.calls).toEqual([['visible']])
    },
  )

  it('coalesces repeated crossings and marks only acknowledged items', async () => {
    vi.useFakeTimers()
    vi.mocked(authRecoveryFetch).mockResolvedValueOnce(Response.json({ entity_ids: ['first'] }))
    const { result } = renderHook(() => useInlineReadBatches('viewer'))
    result.current.enqueue('first')
    result.current.enqueue('first')
    result.current.enqueue('second')
    expect(authRecoveryFetch).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(authRecoveryFetch).toHaveBeenCalledTimes(1)
    expect(authRecoveryFetch).toHaveBeenCalledWith(
      '/api/v1/bookmarks/batch',
      expect.objectContaining({
        method: 'PUT',
        keepalive: true,
        headers: expect.objectContaining({ 'X-Expected-Viewer-Id': 'viewer' }),
        body: JSON.stringify({
          entity_type: 'rss_feed_item',
          predicate: 'read',
          entity_ids: ['first', 'second'],
        }),
      }),
    )
    expect([...result.current.marked]).toEqual(['first'])
  })

  it.each([false, true])(
    'flushes pending reads on pagehide with a lowered cap of one: %s',
    async lowered => {
      const request = vi.mocked(authRecoveryFetch)
      if (lowered) {
        request
          .mockResolvedValueOnce(
            new Response(null, { status: 422, headers: { 'X-Bookmark-Batch-Limit': '1' } }),
          )
          .mockResolvedValueOnce(Response.json({ entity_ids: ['first'] }))
          .mockResolvedValueOnce(Response.json({ entity_ids: ['second'] }))
      } else request.mockResolvedValueOnce(Response.json({ entity_ids: ['first', 'second'] }))
      const { result } = renderHook(() => useInlineReadBatches('viewer', 3))
      result.current.enqueue('first')
      result.current.enqueue('second')
      await act(async () => {
        window.dispatchEvent(new Event('pagehide'))
        expect(request).toHaveBeenCalledTimes(1)
      })
      expect(request).toHaveBeenCalledTimes(lowered ? 3 : 1)
      for (const [, init] of request.mock.calls) {
        expect(init?.keepalive).toBe(true)
        expect(init?.headers).toMatchObject({ 'X-Expected-Viewer-Id': 'viewer' })
      }
      expect([...result.current.marked]).toEqual(['first', 'second'])
      expect(onError).not.toHaveBeenCalled()
    },
  )

  it('does not treat a failed batch as read', async () => {
    vi.mocked(authRecoveryFetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(markRssItemsRead(['first'], 'viewer')).rejects.toThrow('503')
  })
})
