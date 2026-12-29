import { createNextLinkMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import Link from 'next/link'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandLinkItem } from '@/components/command-search/command-link-item'
import { useNavbarKeyboardShortcuts } from '@/components/navbar/use-keyboard-shortcuts'
import { Command, CommandList } from '@/components/ui/command'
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
