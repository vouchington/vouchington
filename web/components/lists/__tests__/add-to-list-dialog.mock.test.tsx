import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { addListPost } from '@/lib/api/client/lists'
import { toast } from 'sonner'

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
  addListPost: vi.fn<typeof addListPost>(),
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
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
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

  it('allows dismissal and retry after an add fails', async () => {
    mockSearchMyLists.mockResolvedValueOnce({
      results: [{ id: 'list-1' }],
      lists: { 'list-1': { id: 'list-1', name: 'Favourites' } },
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    vi.mocked(addListPost)
      .mockRejectedValueOnce(new ApiError('Try later', 429))
      .mockResolvedValueOnce(undefined)
    const onOpenChange = vi.fn<(open: boolean) => void>()
    await act(async () => {
      render(
        <AddToListDialog
          open
          onOpenChange={onOpenChange}
          itemType='post'
          entityId='post-1'
        />,
      )
    })
    const checkbox = await screen.findByRole('checkbox', { name: 'Favourites' })

    await act(async () => {
      fireEvent.click(checkbox)
    })
    expect(addListPost).toHaveBeenCalledExactlyOnceWith('list-1', 'post-1')
    expect(checkbox).not.toBeChecked()
    expect(checkbox).toBeEnabled()
    fireEvent.keyDown(checkbox, { key: 'Escape' })
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)

    // Keep the controlled dialog open to retry in the same checklist.
    onOpenChange.mockClear()
    await act(async () => {
      fireEvent.click(checkbox)
    })
    expect(addListPost).toHaveBeenNthCalledWith(2, 'list-1', 'post-1')
    expect(checkbox).toBeChecked()
    expect(checkbox).toBeEnabled()
    fireEvent.keyDown(checkbox, { key: 'Escape' })
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('reaches lists past the first page', async () => {
    const toastError = vi.spyOn(toast, 'error')
    mockSearchMyLists
      .mockResolvedValueOnce({
        results: [{ id: 'list-1' }],
        lists: { 'list-1': { id: 'list-1', name: 'Newest' } },
        page_info: { has_next_page: true, start_cursor: 'c1', end_cursor: 'c1' },
      })
      .mockRejectedValueOnce(new ApiError('Wait 30 seconds', 429))
      .mockResolvedValueOnce({
        results: [{ id: 'list-2' }],
        lists: { 'list-2': { id: 'list-2', name: 'Oldest' } },
        page_info: { has_next_page: false, start_cursor: 'c2', end_cursor: 'c2' },
      })
    mockGetListsContaining.mockResolvedValue({ list_ids: ['list-2'] })
    await act(async () => {
      render(
        <AddToListDialog
          open
          onOpenChange={vi.fn<(open: boolean) => void>()}
          itemType='post'
          entityId='post-1'
        />,
      )
    })
    const press = async () => {
      const button = await screen.findByRole('button', { name: 'Load more' })
      await waitFor(() => expect(button).toBeEnabled())
      fireEvent.click(button)
    }
    await press()
    await waitFor(() => {
      expect(toastError).toHaveBeenCalledExactlyOnceWith('Wait 30 seconds')
    })
    // The failed page can be asked for again.
    await press()
    expect(await screen.findByLabelText('Oldest')).toBeChecked()
    expect(screen.getByLabelText('Newest')).not.toBeChecked()
    expect(mockSearchMyLists).toHaveBeenLastCalledWith(100, { after: 'c1' })
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })
})
