import { act, renderHook } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNow } from '../use-now'
import React from 'react'

describe('useNow', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns null on the server side', () => {
    const TestComponent = () => {
      const now = useNow()
      return React.createElement('div', null, now === null ? 'server' : 'client')
    }
    const html = renderToString(React.createElement(TestComponent))
    expect(html).toContain('server')
  })

  it('shares the same timer for multiple instances', async () => {
    const mockTime = 1_000_000_000_000
    vi.setSystemTime(mockTime)

    const hook1 = renderHook(() => useNow())
    const hook2 = renderHook(() => useNow())

    expect(vi.getTimerCount()).toBe(1)
    expect(hook1.result.current).toBe(mockTime)
    expect(hook2.result.current).toBe(mockTime)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000)
    })

    expect(hook1.result.current).toBe(mockTime + 20_000)
    expect(hook2.result.current).toBe(mockTime + 20_000)
  })

  it('stops while hidden, catches up on return and stops on unmount', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    const hook = renderHook(() => useNow())
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(90_000)
    hidden.mockReturnValue(false)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(hook.result.current).toBe(Date.now())
    expect(vi.getTimerCount()).toBe(1)
    hook.unmount()
    expect(vi.getTimerCount()).toBe(0)
    hidden.mockRestore()
  })
})
