import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

const { mockGetListsContaining, mockSearchMyLists } = vi.hoisted(() => ({
  mockGetListsContaining: vi.fn<VitestLooseMock>(),
  mockSearchMyLists: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: vi.fn<VitestLooseMock>(() => ({ refresh: vi.fn<VitestLooseMock>() })),
}))
vi.mock(import('@/lib/api/client/lists'), async importOriginal => ({
  ...(await importOriginal()),
  getListsContaining: mockGetListsContaining,
  searchMyLists: mockSearchMyLists,
}))

import { AddToListDialog } from '../add-to-list-dialog'

describe('AddToListDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetListsContaining.mockResolvedValue({ list_ids: [] })
  })

  it('offers a retry when the lists fail to load', async () => {
    mockSearchMyLists.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce({
      results: [{ id: 'list-1' }],
      lists: { 'list-1': { id: 'list-1', name: 'Favourites' } },
    })
    await act(async () => {
      render(
        <AddToListDialog
          open
          onOpenChange={vi.fn<(open: boolean) => void>()}
          itemType='rss_feed_item'
          entityId='item-1'
        />,
      )
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Favourites')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })
})
