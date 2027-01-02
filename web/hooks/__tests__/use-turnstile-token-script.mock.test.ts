import { renderHook, render, screen, waitFor } from '@testing-library/react'
import { resetScriptLoaderForTests } from '@vouchington/script-loader/testing'
import { act, createElement } from 'react'
import { userEvent } from 'storybook/test'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { TURNSTILE_SCRIPT_SRC, type TurnstileApi } from '@vouchington/script-loader/turnstile'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'

vi.mock(import('@/hooks/use-turnstile-token'), async importActual => importActual())

function scripts() {
  return Array.from(document.scripts).filter(script => script.src === TURNSTILE_SCRIPT_SRC)
}

describe('Turnstile script recovery', () => {
  afterEach(() => {
    delete window.turnstile
    vi.useRealTimers()
    for (const script of scripts()) script.remove()
    resetScriptLoaderForTests()
  })

  it.each(['Enter', 'reconnect'])('creates a widget after a missing ID on %s', async retry => {
    const createWidget = vi
      .fn<TurnstileApi['render']>(() => 'widget')
      .mockReturnValueOnce(undefined)
    window.turnstile = {
      render: createWidget,
      getResponse: vi.fn<TurnstileApi['getResponse']>(),
      remove: vi.fn<TurnstileApi['remove']>(),
      reset: vi.fn<TurnstileApi['reset']>(),
    }
    function Field() {
      return createElement(TurnstileField, { turnstile: useTurnstileToken('posts.create') })
    }
    const view = render(createElement(Field))
    act(() => {
      scripts()[0]?.dispatchEvent(new Event('load'))
    })
    await userEvent.tab()
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus()
    if (retry === 'Enter') await userEvent.keyboard('{Enter}')
    else {
      await act(async () => {
        window.dispatchEvent(new Event('online'))
        await Promise.resolve()
      })
    }
    // The new widget is created in one render and the error clears in the next.
    await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
    expect(createWidget).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(view.container.firstElementChild).toHaveFocus())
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
