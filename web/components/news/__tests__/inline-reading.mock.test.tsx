import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, renderHook, screen } from '@testing-library/react'
import { authRecoveryFetch } from '@/lib/api/client/auth-recovery-fetch'
import { markRssItemsRead } from '@/lib/api/client/bookmarks'
import { NearViewportMedia } from '@/components/rss-feed-items/near-viewport-media'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { useInlineReadBatches } from '../use-inline-read-batches'

vi.mock(import('@/lib/api/client/auth-recovery-fetch'), () => ({
  authRecoveryFetch: vi.fn<typeof authRecoveryFetch>(),
}))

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

  it('coalesces repeated crossings and marks only acknowledged items', async () => {
    vi.useFakeTimers()
    vi.mocked(authRecoveryFetch).mockResolvedValueOnce(Response.json({ entity_ids: ['first'] }))
    const { result } = renderHook(useInlineReadBatches)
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
        body: JSON.stringify({
          entity_type: 'rss_feed_item',
          predicate: 'read',
          entity_ids: ['first', 'second'],
        }),
      }),
    )
    expect([...result.current.marked]).toEqual(['first'])
  })

  it('does not treat a failed batch as read', async () => {
    vi.mocked(authRecoveryFetch).mockResolvedValueOnce(new Response(null, { status: 503 }))
    await expect(markRssItemsRead(['first'])).rejects.toThrow('503')
  })
})
