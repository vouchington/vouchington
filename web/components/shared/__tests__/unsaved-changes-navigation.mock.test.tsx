import { useUnsavedChanges } from '@vouchington/react-unsaved-changes'
import { createNextLinkMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CommandLinkItem } from '@/components/command-search/command-link-item'
import { useNavbarKeyboardShortcuts } from '@/components/navbar/use-keyboard-shortcuts'
import { Command, CommandList } from '@/components/ui/command'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('next/link'), () => createNextLinkMock())

describe('unsaved changes during shortcut navigation', () => {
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
    const { result, rerender } = renderHook((dirty: boolean) => useUnsavedChanges(dirty, push), {
      initialProps: true,
    })
    fireEvent.keyDown(window, { key: '.', ctrlKey: true })
    expect(push).not.toHaveBeenCalled()
    expect(result.current.open).toBe(true)
    act(() => result.current.handleLeave())
    expect(push).toHaveBeenCalledExactlyOnceWith('/my/preferences')
    rerender(false)
    fireEvent.keyDown(window, { key: '.', metaKey: true })
    expect(push).toHaveBeenCalledTimes(2)
  })

  it.each(['keyboard', 'click'])('guards command search selection by %s', kind => {
    const pushRoute = vi.fn<(href: string) => void>()
    const { result } = renderHook(() => useUnsavedChanges(true, pushRoute))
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
    expect(pushRoute).toHaveBeenCalledExactlyOnceWith('/topics/create')
  })
})
