import * as Sentry from '@sentry/nextjs'
import { act, fireEvent, renderHook } from '@testing-library/react'
import { useUnsavedChanges } from '@vouchington/react-unsaved-changes'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RUNTIME_PUBLIC_CONFIG_READY_EVENT } from './lib/runtime-public-config'
import {
  clearRuntimePublicConfigForTest,
  setRuntimePublicConfigForTest,
} from './test-helpers/runtime-public-config'

const { sentryInitCall, mockSentryInit } = vi.hoisted(() => {
  const capturedInit: { options?: Parameters<typeof Sentry.init>[0] } = {}
  return {
    sentryInitCall: capturedInit,
    mockSentryInit: vi.fn<typeof Sentry.init>(options => {
      capturedInit.options = options
    }),
  }
})

vi.mock<typeof import('@sentry/nextjs')>(import('@sentry/nextjs'), () => ({
  init: mockSentryInit,
  captureException: vi.fn<typeof Sentry.captureException>(),
  close: vi.fn<typeof Sentry.close>(),
  getClient: () => undefined,
  captureRouterTransitionStart:
    vi.fn<(typeof import('@sentry/nextjs'))['captureRouterTransitionStart']>(),
}))

function getInitOptions(): Record<string, unknown> {
  const options = sentryInitCall.options
  if (!options) throw new Error('Expected Sentry.init to be called')
  return options as Record<string, unknown>
}

import './instrumentation-client'

describe('client Sentry instrumentation', () => {
  afterEach(() => {
    localStorage.setItem('cookie-consent', 'essential')
    window.dispatchEvent(new Event('cookie-consent-changed'))
    clearRuntimePublicConfigForTest()
  })

  it('waits for consent then registers request metadata scrubbing', async () => {
    expect(mockSentryInit).not.toHaveBeenCalled()
    window.dispatchEvent(new Event(RUNTIME_PUBLIC_CONFIG_READY_EVENT))
    expect(mockSentryInit).not.toHaveBeenCalled()
    localStorage.setItem('cookie-consent', 'all')
    window.dispatchEvent(new Event('cookie-consent-changed'))
    expect(sentryInitCall.options).toBeUndefined()
    setRuntimePublicConfigForTest({
      environment: 'production',
      sentryDsn: 'https://public@example.test/123',
    })
    window.dispatchEvent(new Event(RUNTIME_PUBLIC_CONFIG_READY_EVENT))

    const options = getInitOptions()
    const beforeSend = options.beforeSend as (
      event: Record<string, unknown>,
      hint: Record<string, unknown>,
    ) => unknown
    const result = await beforeSend(
      {
        request: {
          url: 'https://example.com/verify?token=secret',
          headers: { authorization: 'Bearer secret' },
        },
      },
      {},
    )

    expect(result).toEqual({
      request: {
        url: 'https://example.com/verify',
        headers: { authorization: '[Filtered]' },
      },
    })
    expect(options.beforeSendSpan).toBeTypeOf('function')
  })
})

describe('client history guard', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks before Back loses a form and reports a traversal that fails', async () => {
    const form = { key: 'form', url: new URL('/posts/new', location.href).href }
    const failure = Promise.withResolvers<void>()
    const traverseTo = vi
      .fn<(key: string) => { committed: Promise<void>; finished: Promise<void> }>()
      .mockReturnValueOnce({ committed: Promise.resolve(), finished: Promise.resolve() })
      .mockReturnValueOnce({ committed: failure.promise, finished: failure.promise })
    const browser = Object.assign(new EventTarget(), { currentEntry: form, traverseTo })
    vi.stubGlobal('navigation', browser)
    const { result } = renderHook(() => useUnsavedChanges(true, vi.fn<(href: string) => void>()))

    browser.currentEntry = { key: 'previous', url: new URL('/posts', location.href).href }
    fireEvent(window, new PopStateEvent('popstate'))
    browser.currentEntry = form
    fireEvent(window, new PopStateEvent('popstate'))
    expect(result.current.open).toBe(true)

    act(() => result.current.handleLeave())
    expect(traverseTo.mock.calls).toEqual([['form'], ['previous']])
    const error = new DOMException('Missing entry', 'InvalidStateError')
    failure.reject(error)
    await failure.promise.catch(() => undefined)
    expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(error)
  })
})
