import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent } from '@/components/ui/dropdown-menu'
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
  searchMyLists: vi.fn<VitestLooseMock>().mockResolvedValue({ results: [], lists: {} }),
}))

import { AddToListMenuItem } from '../add-to-list-menu-item'

describe('creating a list from the "Add to list" dialog', () => {
  beforeEach(() => {
    addListPost.mockReset().mockResolvedValue(undefined)
    createList.mockReset()
  })

  it('adds the open item to the new list and drops the saved pages', async () => {
    createList.mockResolvedValue({ list: { id: 'list-1', name: 'Favourites' } })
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
      target: { value: 'Favourites' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create and add' }))

    expect(await screen.findByRole('checkbox', { name: 'Favourites', checked: true })).toBeVisible()
    expect(createList).toHaveBeenCalledWith({ name: 'Favourites' })
    expect(addListPost).toHaveBeenCalledWith('list-1', 'post-1')
    expect(refresh).toHaveBeenCalledOnce()
  })
})
