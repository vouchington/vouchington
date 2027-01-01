import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { BusyButtonFocus } from '@/lib/focus/busy-button-focus'
import { renderMenuItem } from '@/test-helpers/render-menu-item'

const { addListPost, createList, refresh } = vi.hoisted(() => ({
  refresh: vi.fn<VitestLooseMock>(),
  addListPost: vi.fn<VitestLooseMock>(),
  createList: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: vi.fn<VitestLooseMock>(() => ({ refresh })),
}))

vi.mock(import('@/lib/api/client/lists'), () => ({
  addListPost,
  createList,
  addListRssFeedItem: vi.fn<VitestLooseMock>(),
  getListsContaining: vi.fn<VitestLooseMock>().mockResolvedValue({ list_ids: [] }),
  removeListPost: vi.fn<VitestLooseMock>(),
  removeListRssFeedItem: vi.fn<VitestLooseMock>(),
  searchMyLists: vi.fn<VitestLooseMock>().mockResolvedValue({
    results: [],
    lists: {},
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  }),
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

import { onSuccess } from '@/lib/on-error'
import { AddToListMenuItem } from '../add-to-list-menu-item'

async function createFavourites(beforePress?: (button: HTMLElement) => void, name = 'Favourites') {
  renderMenuItem(
    <DropdownMenu open>
      <DropdownMenuContent>
        <AddToListMenuItem
          itemType='post'
          entityId='post-1'
        />
      </DropdownMenuContent>
    </DropdownMenu>,
  )
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add to List' }))
  fireEvent.change(await screen.findByRole('textbox', { name: 'New list name' }), {
    target: { value: name },
  })
  const button = screen.getByRole('button', { name: 'Create and add' })
  beforePress?.(button)
  fireEvent.click(button)
}

describe('creating a list from the "Add to list" dialog', () => {
  beforeEach(() => {
    addListPost.mockReset().mockResolvedValue(undefined)
    createList.mockReset()
    refresh.mockClear()
    vi.mocked(onSuccess).mockClear()
  })

  it('stays open and keeps the next name typed while creating a list', async () => {
    const pending = Promise.withResolvers<unknown>()
    createList.mockReturnValue(pending.promise)
    await createFavourites()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeVisible()
    const name = screen.getByRole('textbox', { name: 'New list name' })
    fireEvent.change(name, { target: { value: 'Next trip' } })

    pending.resolve({ list: { id: 'list-1', name: 'Favourites' } })
    await screen.findByRole('checkbox', { name: 'Favourites', checked: true })
    expect(name).toHaveValue('Next trip')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('gives the focus back to the button after a list is created by keyboard', async () => {
    render(<BusyButtonFocus />)
    const pending = Promise.withResolvers<unknown>()
    createList.mockReturnValue(pending.promise)
    await createFavourites(button => {
      button.focus()
      fireEvent.keyDown(button, { key: 'Enter' })
    })
    const button = screen.getByRole('button', { name: 'Create and add' })
    expect(button).toBeDisabled()
    // A browser drops the focus from a disabled button. jsdom does not.
    button.blur()

    pending.resolve({ list: { id: 'list-1', name: 'Favourites' } })

    await waitFor(() => expect(button).toHaveFocus())
    expect(screen.getByRole('textbox', { name: 'New list name' })).toHaveValue('')
  })

  it.each(['', '   '])('does not create a list named "%s"', async name => {
    await createFavourites(undefined, name)

    expect(createList).not.toHaveBeenCalled()
  })

  it('adds the open item to the new list and drops the saved pages', async () => {
    createList.mockResolvedValue({ list: { id: 'list-1', name: 'Favourites' } })
    await createFavourites()

    expect(await screen.findByRole('checkbox', { name: 'Favourites', checked: true })).toBeVisible()
    expect(createList).toHaveBeenCalledWith({ name: 'Favourites' }, expect.any(String))
    expect(addListPost).toHaveBeenCalledWith('list-1', 'post-1')
    expect(refresh).toHaveBeenCalledOnce()
    expect(onSuccess).toHaveBeenCalledExactlyOnceWith('List created')
  })

  it('explains a name that is too long instead of sending it', async () => {
    await createFavourites(undefined, '😀'.repeat(256))
    expect(createList).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Use 255 characters or fewer.')
  })

  it('counts an emoji as one character, as the server does', async () => {
    createList.mockResolvedValue({ list: { id: 'list-1', name: 'Emoji' } })
    const name = '😀'.repeat(255)
    await createFavourites(undefined, name)
    await waitFor(() => expect(createList).toHaveBeenCalledWith({ name }, expect.any(String)))
  })
})
