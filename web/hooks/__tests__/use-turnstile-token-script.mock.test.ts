import { act, renderHook } from '@testing-library/react'
import { resetScriptLoaderForTests } from '@vouchington/script-loader/testing'
import { TURNSTILE_SCRIPT_SRC } from '@vouchington/script-loader/turnstile'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'

vi.mock(import('@/hooks/use-turnstile-token'), async importActual => importActual())

function scripts() {
  return Array.from(document.scripts).filter(script => script.src === TURNSTILE_SCRIPT_SRC)
}

describe('Turnstile script recovery', () => {
  afterEach(() => {
    vi.useRealTimers()
    for (const script of scripts()) script.remove()
    resetScriptLoaderForTests()
  })

  it('retries a failed script once per request even during the loader cooldown', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useTurnstileToken('posts.create'))
    expect(scripts()).toHaveLength(1)
    act(() => {
      scripts()[0]?.dispatchEvent(new Event('error'))
      vi.advanceTimersByTime(1000)
    })
    expect(result.current.isError).toBe(true)
    act(() => result.current.reset())
    expect(scripts()).toHaveLength(2)
    act(() => {
      scripts()[1]?.dispatchEvent(new Event('error'))
      vi.advanceTimersByTime(1000)
    })
    expect(scripts()).toHaveLength(2)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(scripts()).toHaveLength(3)
  })
})
