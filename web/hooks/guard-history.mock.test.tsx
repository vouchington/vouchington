import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { act, fireEvent, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { discardChangesAndGoBack, interceptHistory } from './guard-history'
import { useUnsavedChanges } from './use-unsaved-changes'

const { captureException } = vi.hoisted(() => ({
  captureException: vi.fn<(error: unknown) => void>(),
}))
vi.mock(import('@sentry/nextjs'), () => ({ captureException }) as never)
vi.mock(import('next/navigation'), () => navMockModule)
const nav = createNavMock()

describe('history traversal', () => {
  let listeners: AbortController
  beforeEach(() => {
    listeners = new AbortController()
    nav.reset()
    captureException.mockClear()
  })

  function historyGuard(index = 1) {
    const routed = vi.fn<() => void>()
    const traverseTo = vi.fn<
      (key: string) => { committed: Promise<void>; finished: Promise<void> }
    >(() => ({
      committed: Promise.resolve(),
      finished: Promise.resolve(),
    }))
    const browser = Object.assign(new EventTarget(), {
      currentEntry: { key: 'form', index, url: new URL('/news?rss_item=1', location.href).href },
      entries: () => [{ key: 'previous' }, { key: 'form' }, { key: 'next' }],
      traverseTo,
    })
    vi.stubGlobal('navigation', browser)
    window.addEventListener('popstate', interceptHistory, {
      capture: true,
      signal: listeners.signal,
    })
    window.addEventListener('popstate', routed, { signal: listeners.signal })
    function visit(key: string, path: string) {
      const from = browser.currentEntry
      browser.currentEntry = { key, index, url: new URL(path, location.href).href }
      browser.dispatchEvent(
        Object.assign(new Event('currententrychange'), { from, navigationType: 'traverse' }),
      )
      browser.dispatchEvent(
        Object.assign(new Event('currententrychange'), {
          from: browser.currentEntry,
          navigationType: 'replace',
        }),
      )
      fireEvent(window, new PopStateEvent('popstate'))
    }
    return { visit, traverseTo, routed }
  }

  afterEach(() => {
    listeners.abort()
    vi.unstubAllGlobals()
  })

  it('lets Cancel discard a dirty form by going to the preceding entry', () => {
    const { visit, traverseTo, routed } = historyGuard()
    const { result } = renderHook(() => useUnsavedChanges(true))
    const back = vi.fn<() => void>()
    discardChangesAndGoBack(back)
    expect(back).not.toHaveBeenCalled()
    expect(traverseTo).toHaveBeenCalledExactlyOnceWith('previous')
    visit('previous', '/posts')
    expect(routed).toHaveBeenCalledTimes(1)
    expect(result.current.open).toBe(false)
  })

  it.each([
    { dirty: false, index: 1, reason: 'without an active guard' },
    { dirty: true, index: 0, reason: 'without a previous entry' },
  ])('falls back to the router $reason and still guards a later Back', ({ dirty, index }) => {
    const { visit, traverseTo } = historyGuard(index)
    const { result, rerender } = renderHook((changed: boolean) => useUnsavedChanges(changed), {
      initialProps: dirty,
    })
    const back = vi.fn<() => void>()
    discardChangesAndGoBack(back)
    expect(back).toHaveBeenCalledTimes(1)
    expect(traverseTo).not.toHaveBeenCalled()
    rerender(true)
    visit('previous', '/posts')
    expect(traverseTo).toHaveBeenCalledExactlyOnceWith('form')
    visit('form', '/news?rss_item=1')
    expect(result.current.open).toBe(true)
  })

  it('asks on a real Back after Cancel was interrupted', async () => {
    const { visit, traverseTo } = historyGuard()
    const { result } = renderHook(() => useUnsavedChanges(true))
    const failed = Promise.reject(new DOMException('Interrupted', 'AbortError'))
    traverseTo.mockReturnValueOnce({ committed: failed, finished: failed })
    discardChangesAndGoBack(vi.fn<() => void>())
    await expect(failed).rejects.toHaveProperty('name', 'AbortError')
    visit('previous', '/posts')
    expect(traverseTo).toHaveBeenLastCalledWith('form')
    visit('form', '/news?rss_item=1')
    expect(result.current.open).toBe(true)
  })

  it('restores once for two dirty forms and replays the chosen entry only on Leave', () => {
    const { visit, traverseTo, routed } = historyGuard()
    const { result } = renderHook(() => [useUnsavedChanges(true), useUnsavedChanges(true)])
    visit('next', '/topics')
    expect(traverseTo).toHaveBeenCalledExactlyOnceWith('form')
    visit('form', '/news?rss_item=1')
    expect(result.current.map(guard => guard.open)).toEqual([true, false])
    expect(routed).not.toHaveBeenCalled()
    act(() => result.current[0]!.cancel())
    visit('next', '/topics')
    visit('form', '/news?rss_item=1')
    act(() => result.current[0]!.handleLeave())
    expect(traverseTo.mock.calls).toEqual([['form'], ['form'], ['next']])
    visit('next', '/topics')
    expect(routed).toHaveBeenCalledTimes(1)
    expect(result.current.every(guard => !guard.open)).toBe(true)
  })

  it('guards a query that closes an article, allows fragments and stops after save', () => {
    const { visit, traverseTo, routed } = historyGuard()
    const { result, rerender } = renderHook((dirty: boolean) => useUnsavedChanges(dirty), {
      initialProps: true,
    })
    visit('hash', '/news?rss_item=1#title')
    visit('list', '/news')
    expect(traverseTo).toHaveBeenCalledExactlyOnceWith('hash')
    visit('hash', '/news?rss_item=1#title')
    expect(result.current.open).toBe(true)
    rerender(false)
    visit('list', '/news')
    expect(result.current.open).toBe(false)
    expect(routed).toHaveBeenCalledTimes(2)
  })

  it('keeps the original entry and last destination through overlapping traversals', async () => {
    const { visit, traverseTo, routed } = historyGuard()
    const { result } = renderHook(() => useUnsavedChanges(true))
    const first = Promise.withResolvers<void>()
    traverseTo.mockReturnValueOnce({ committed: first.promise, finished: first.promise })
    visit('middle', '/topics')
    visit('last', '/posts')
    first.reject(new DOMException('Interrupted', 'AbortError'))
    await first.promise.catch(() => undefined)
    expect(traverseTo.mock.calls).toEqual([['form'], ['form']])
    visit('form', '/news?rss_item=1')
    expect(result.current.open).toBe(true)
    expect(routed).not.toHaveBeenCalled()
    act(() => result.current.handleLeave())
    expect(traverseTo).toHaveBeenLastCalledWith('last')
    expect(captureException).not.toHaveBeenCalled()
  })

  it('clears a failed restore and reports a missing entry once', async () => {
    const { visit, traverseTo, routed } = historyGuard()
    const { result } = renderHook(() => useUnsavedChanges(true))
    const error = new DOMException('Missing entry', 'InvalidStateError')
    const failed = Promise.reject(error)
    traverseTo.mockReturnValueOnce({ committed: failed, finished: failed })
    visit('list', '/news')
    await failed.catch(() => undefined)
    expect(captureException).toHaveBeenCalledExactlyOnceWith(error)
    visit('form', '/news?rss_item=1')
    expect(routed).toHaveBeenCalledTimes(1)
    expect(result.current.open).toBe(false)
  })

  it('asks again after an interrupted Leave', async () => {
    const { visit, traverseTo } = historyGuard()
    const { result } = renderHook(() => useUnsavedChanges(true))
    visit('next', '/topics')
    visit('form', '/news?rss_item=1')
    const finished = Promise.reject(new DOMException('Interrupted', 'AbortError'))
    traverseTo.mockReturnValueOnce({ committed: Promise.resolve(), finished })
    act(() => result.current.handleLeave())
    await finished.catch(() => undefined)
    visit('next', '/topics')
    expect(traverseTo).toHaveBeenLastCalledWith('form')
    expect(captureException).not.toHaveBeenCalled()
  })
})
