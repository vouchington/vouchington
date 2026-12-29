import { createNextLinkMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import Link from 'next/link'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandLinkItem } from '@/components/command-search/command-link-item'
import { useNavbarKeyboardShortcuts } from '@/components/navbar/use-keyboard-shortcuts'
import { Command, CommandList } from '@/components/ui/command'
import { interceptHistory } from './guard-history'
import { useUnsavedChanges } from './use-unsaved-changes'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('next/link'), () => createNextLinkMock())
const nav = createNavMock()

describe('unsaved changes during shortcut navigation', () => {
  beforeEach(() => nav.reset())

  it('waits for confirmation before opening preferences and stops guarding after save', () => {
    const push = vi.fn<(href: string) => void>()
    renderHook(() =>
      useNavbarKeyboardShortcuts({
        isAuthenticated: true,
        onOpenSearch: vi.fn<() => void>(),
        onOpenShortcuts: vi.fn<() => void>(),
        push,
      }),
    )
    const { result, rerender } = renderHook((dirty: boolean) => useUnsavedChanges(dirty), {
      initialProps: true,
    })
    fireEvent.keyDown(window, { key: '.', ctrlKey: true })
    expect(push).not.toHaveBeenCalled()
    expect(result.current.open).toBe(true)
    act(() => result.current.handleLeave())
    expect(nav.push).toHaveBeenCalledWith('/my/preferences')
    rerender(false)
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(push).toHaveBeenCalledWith('/my/preferences')
  })

  it.each(['keyboard', 'click'])('guards command search selection by %s', kind => {
    const pushRoute = vi.fn<(href: string) => void>()
    const { result } = renderHook(() => useUnsavedChanges(true))
    render(
      <Command shouldFilter={false}>
        <CommandList>
          <CommandLinkItem
            href='/topics/create'
            external={false}
            label={{ kind: 'ui-text', text: 'Create Topic' }}
            sublabel='/topics/create'
            onOpenChange={vi.fn<(open: boolean) => void>()}
            pushRoute={pushRoute}
          />
        </CommandList>
      </Command>,
    )
    const option = screen.getByRole('option')
    if (kind === 'keyboard') fireEvent(option, new Event('cmdk-item-select'))
    else fireEvent.click(option)
    expect(pushRoute).not.toHaveBeenCalled()
    expect(result.current.open).toBe(true)
    act(() => result.current.handleLeave())
    expect(nav.push).toHaveBeenCalledExactlyOnceWith('/topics/create')
  })

  it("lets a form's own Cancel link leave without asking", () => {
    const { result } = renderHook(() => useUnsavedChanges(true))
    render(
      <>
        <Link
          prefetch={false}
          href='/cards'
          data-discards-changes
        >
          Cancel
        </Link>
        <Link
          prefetch={false}
          href='/topics'
        >
          Topics
        </Link>
      </>,
    )
    // jsdom cannot follow a link; the hook runs first, in the capture phase.
    const stay = (event: Event) => event.preventDefault()
    document.addEventListener('click', stay)
    fireEvent.click(screen.getByRole('link', { name: 'Cancel' }))
    expect(result.current.open).toBe(false)
    fireEvent.click(screen.getByRole('link', { name: 'Topics' }))
    expect(result.current.open).toBe(true)
    document.removeEventListener('click', stay)
  })
})

describe('history traversal', () => {
  let listeners: AbortController
  beforeEach(() => {
    listeners = new AbortController()
  })

  function historyGuard() {
    const traversal = new EventTarget()
    const routed = vi.fn<() => void>()
    const traverseTo = vi.fn<(key: string) => void>(key => {
      visit(key, key === 'form' ? '/' : '/topics')
    })
    const browser = Object.assign(traversal, {
      currentEntry: { key: 'form', url: location.href },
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
      browser.currentEntry = { key, url: new URL(path, location.href).href }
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

  it('restores once for two dirty forms and replays the chosen entry only on Leave', () => {
    const { visit, traverseTo, routed } = historyGuard()
    const { result } = renderHook(() => [useUnsavedChanges(true), useUnsavedChanges(true)])
    visit('next', '/topics')
    expect(result.current.map(guard => guard.open)).toEqual([true, false])
    expect(traverseTo).toHaveBeenCalledExactlyOnceWith('form')
    expect(routed).not.toHaveBeenCalled()
    act(() => result.current[0]!.cancel())
    visit('next', '/topics')
    act(() => result.current[0]!.handleLeave())
    expect(traverseTo.mock.calls).toEqual([['form'], ['form'], ['next']])
    expect(routed).toHaveBeenCalledTimes(1)
    expect(result.current.every(guard => !guard.open)).toBe(true)
  })

  it('ignores query and fragment changes and stops guarding after save', () => {
    const { visit, traverseTo, routed } = historyGuard()
    const { result, rerender } = renderHook((dirty: boolean) => useUnsavedChanges(dirty), {
      initialProps: true,
    })
    visit('query', '/?page=2')
    visit('hash', '/?page=2#title')
    rerender(false)
    visit('previous', '/topics')
    expect(result.current.open).toBe(false)
    expect(traverseTo).not.toHaveBeenCalled()
    expect(routed).toHaveBeenCalledTimes(3)
  })
})
