import { act, renderHook } from '@testing-library/react'
import type { TurnstileApi } from '@vouchington/script-loader/turnstile'
import { resetScriptLoaderForTests } from '@vouchington/script-loader/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useTurnstileAction } from './use-turnstile-action'

describe('useTurnstileAction', () => {
  afterEach(() => {
    delete window.turnstile
    for (const script of document.querySelectorAll('script')) script.remove()
    resetScriptLoaderForTests()
  })

  it('renders the widget with the action the backend expects for the tag', () => {
    const render = vi.fn<TurnstileApi['render']>(() => 'widget-id')
    window.turnstile = {
      getResponse: vi.fn<TurnstileApi['getResponse']>(),
      remove: vi.fn<TurnstileApi['remove']>(),
      render,
      reset: vi.fn<TurnstileApi['reset']>(),
    }
    const { result, rerender } = renderHook(
      ({ actionTag }) =>
        useTurnstileAction({
          actionTag,
          appearance: 'interaction-only',
          onSuccess: vi.fn<(token: string) => void>(),
          siteKey: 'site',
        }),
      { initialProps: { actionTag: 'posts.create' } },
    )
    const container = document.createElement('div')
    act(() => {
      result.current.ref(container)
      document.querySelector('script')?.dispatchEvent(new Event('load'))
    })

    expect(render).toHaveBeenLastCalledWith(
      container,
      expect.objectContaining({
        action: 'posts-create',
        appearance: 'interaction-only',
        sitekey: 'site',
      }),
    )

    rerender({ actionTag: 'communities.create-post' })
    expect(render).toHaveBeenLastCalledWith(
      container,
      expect.objectContaining({ action: 'communities-create-post' }),
    )
  })
})
