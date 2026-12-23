import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSingleKeyShortcutsEnabled } from '@/lib/single-key-shortcuts'
import { usePageShortcuts } from './use-page-shortcuts'

const push = vi.fn<(url: string) => void>()
const onOpenWrite = vi.fn<() => void>()
const onSave = vi.fn<(id: string) => void>()

function Row({ id }: { id: string }) {
  return (
    <div data-shortcut-row=''>
      <a
        href={`#${id}`}
        data-shortcut-item=''
      >
        {id}
      </a>
      <button
        type='button'
        data-shortcut-save=''
        onClick={() => onSave(id)}
      >
        Save {id}
      </button>
    </div>
  )
}

function Page({ isAuthenticated = true }: { isAuthenticated?: boolean }) {
  usePageShortcuts({ isAuthenticated, onOpenWrite, push })
  return (
    <main>
      <input aria-label='Filter' />
      <Row id='first' />
      <Row id='second' />
    </main>
  )
}

function press(key: string) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key })
}

describe('usePageShortcuts', () => {
  beforeEach(() => {
    // jsdom has no layout: every element counts as visible, and nothing scrolls.
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    Element.prototype.scrollIntoView = vi.fn<() => void>()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
    setSingleKeyShortcutsEnabled(true)
  })

  it('moves the focus through the list and stops at its ends', () => {
    render(<Page />)
    press('j')
    expect(screen.getByRole('link', { name: 'first' })).toHaveFocus()
    press('j')
    press('j')
    expect(screen.getByRole('link', { name: 'second' })).toHaveFocus()
    press('k')
    press('k')
    expect(screen.getByRole('link', { name: 'first' })).toHaveFocus()
  })

  it('saves only the item that has the focus', () => {
    render(<Page />)
    press('s')
    expect(onSave).not.toHaveBeenCalled()
    press('j')
    press('j')
    press('s')
    expect(onSave.mock.calls).toEqual([['second']])
  })

  it('saves the focused comment, never its replies or the post', () => {
    function Comments() {
      usePageShortcuts({ isAuthenticated: true, onOpenWrite, push })
      const save = (id: string) => (
        <button
          type='button'
          data-shortcut-save=''
          onClick={() => onSave(id)}
        >
          Save {id}
        </button>
      )
      return (
        <main>
          {save('post')}
          <div data-shortcut-row=''>
            <button type='button'>Reply to comment</button>
            {save('comment')}
            <div data-shortcut-row=''>
              <button type='button'>Expand deleted reply</button>
              <div data-shortcut-row=''>{save('nested reply')}</div>
            </div>
          </div>
        </main>
      )
    }
    render(<Comments />)
    press('s')
    screen.getByRole('button', { name: 'Reply to comment' }).focus()
    press('s')
    screen.getByRole('button', { name: 'Expand deleted reply' }).focus()
    press('s')
    expect(onSave.mock.calls).toEqual([['post'], ['comment']])
  })

  it('goes to a page with two keys, and forgets the first after another key', () => {
    render(<Page />)
    press('g')
    press('n')
    expect(push.mock.calls).toEqual([['/my/notifications']])
    press('g')
    press('x')
    press('n')
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('offers signed-out visitors only the home page', () => {
    render(<Page isAuthenticated={false} />)
    press('g')
    press('m')
    press('c')
    expect(push).not.toHaveBeenCalled()
    expect(onOpenWrite).not.toHaveBeenCalled()
    press('g')
    press('h')
    expect(push.mock.calls).toEqual([['/']])
  })

  it('does nothing while typing, with a dialog open, or when turned off', () => {
    const { rerender } = render(<Page />)
    screen.getByRole('textbox', { name: 'Filter' }).focus()
    press('c')
    screen.getByRole('textbox', { name: 'Filter' }).blur()

    rerender(
      <>
        <Page />
        <dialog
          open
          aria-label='Search'
        />
      </>,
    )
    press('c')

    rerender(<Page />)
    setSingleKeyShortcutsEnabled(false)
    press('c')
    expect(onOpenWrite).not.toHaveBeenCalled()

    setSingleKeyShortcutsEnabled(true)
    press('c')
    expect(onOpenWrite).toHaveBeenCalledTimes(1)
  })

  it('can be turned off in a browser that blocks site storage', () => {
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    render(<Page />)

    setSingleKeyShortcutsEnabled(false)
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(document.body).toHaveFocus()

    setSingleKeyShortcutsEnabled(true)
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(screen.getByRole('link', { name: 'first' })).toHaveFocus()
  })

  it('leaves a key alone when something else already used it', () => {
    render(<Page />)
    const claim = (event: KeyboardEvent) => event.preventDefault()
    window.addEventListener('keydown', claim, true)
    press('j')
    window.removeEventListener('keydown', claim, true)
    expect(document.body).toHaveFocus()
  })
})
