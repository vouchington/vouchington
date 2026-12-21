import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePendingAiRefresh } from './use-pending-ai-refresh'

describe('usePendingAiRefresh', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stops refreshing when the result arrives or the view unmounts', async () => {
    vi.useFakeTimers()
    const refresh = vi.fn<() => void>()
    const { rerender, unmount } = renderHook(
      (pending: boolean) => usePendingAiRefresh(pending, refresh),
      { initialProps: true },
    )
    await act(() => vi.advanceTimersByTimeAsync(5000))
    rerender(false)
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(refresh).toHaveBeenCalledTimes(1)
    rerender(true)
    unmount()
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('allows one last refresh at 60 seconds and reports the expired wait once', async () => {
    vi.useFakeTimers()
    const refresh = vi.fn<() => void>()
    const expired = vi.fn<(keys: readonly string[]) => void>()
    const { unmount } = renderHook(() => usePendingAiRefresh(true, refresh, 'draft', expired))
    await act(() => vi.advanceTimersByTimeAsync(75000))
    expect(refresh).toHaveBeenCalledTimes(12)
    expect(expired.mock.calls).toEqual([[['draft']]])
    unmount()
  })
})
