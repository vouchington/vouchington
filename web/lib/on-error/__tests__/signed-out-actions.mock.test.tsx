import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { HostnameModerationControls } from '@/components/domains/hostname-moderation-controls'
import { AddToListMenuItem } from '@/components/lists/add-to-list-menu-item'
import { TagItem } from '@/components/tags/tag-item'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { submitEntityRelationVote } from '@/lib/api/client/entity-relations'
import { updateHostname } from '@/lib/api/client/hostnames'
import { addListPost, getListsContaining, searchMyLists } from '@/lib/api/client/lists'
import { ErrorMessages } from '@/lib/i18n/error-messages'
import { renderMenuItem } from '@/test-helpers/render-menu-item'

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: vi.fn<VitestLooseMock>(() => ({ refresh: vi.fn<VitestLooseMock>() })),
}))
vi.mock(import('@/lib/api/client/entity-relations'), async importOriginal => ({
  ...(await importOriginal()),
  submitEntityRelationVote: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/hostnames'), async importOriginal => ({
  ...(await importOriginal()),
  updateHostname: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/lists'), async importOriginal => ({
  ...(await importOriginal()),
  addListPost: vi.fn<VitestLooseMock>(),
  getListsContaining: vi.fn<VitestLooseMock>(),
  searchMyLists: vi.fn<VitestLooseMock>(),
}))

const SIGNED_OUT_TOAST = [
  'You are signed out. Sign in from another tab, then try again here.',
  expect.objectContaining({ action: expect.anything() }),
] as const
const signedOut = () => new ApiError('Unauthorized', 401, { code: 'AUTH_REQUIRED' })

function renderAddToList() {
  renderMenuItem(
    <DropdownMenu open>
      <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <AddToListMenuItem
          itemType='post'
          entityId='post-1'
        />
      </DropdownMenuContent>
    </DropdownMenu>,
  )
  fireEvent.click(screen.getByRole('menuitem'))
}

describe('actions after the session has ended', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(toast, 'error')
    render(<ErrorMessages />)
  })

  it('offers to sign in again on a tag vote', async () => {
    vi.mocked(submitEntityRelationVote).mockRejectedValue(signedOut())
    render(
      <TagItem
        relation={{
          id: 'rel-1',
          object_id: 'topic-1',
          created_at: '2026-01-01T00:00:00Z',
          created_by_id: 'user-1',
          votes_count_up: 2,
          votes_count_down: 0,
          object_data: { id: 'topic-1', name: 'Chase', topic_type: 'card' },
        }}
        objectType='topic'
        showVoting
        isAuthenticated
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Confirm/ }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(...SIGNED_OUT_TOAST))
  })

  it('offers to sign in again when blocking a website', async () => {
    vi.mocked(updateHostname).mockRejectedValue(signedOut())
    render(
      <HostnameModerationControls
        hostnameId='hostname-1'
        blocked={false}
        crawlable
        linkRelFollow
      />,
    )

    fireEvent.click(screen.getAllByRole('switch')[0]!)
    fireEvent.click(await screen.findByRole('button', { name: 'Block hostname' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(...SIGNED_OUT_TOAST))
  })

  it('offers to sign in again when the lists do not load', async () => {
    vi.mocked(getListsContaining).mockRejectedValue(signedOut())
    vi.mocked(searchMyLists).mockRejectedValue(signedOut())
    renderAddToList()

    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(...SIGNED_OUT_TOAST))
  })

  it('offers to sign in again when adding to a list', async () => {
    vi.mocked(getListsContaining).mockResolvedValue({ list_ids: [] })
    vi.mocked(searchMyLists).mockResolvedValue({
      results: [{ __entity_type: 'list', id: 'list-1' }],
      lists: { 'list-1': { id: 'list-1', name: 'Favourites' } },
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    } as unknown as Awaited<ReturnType<typeof searchMyLists>>)
    vi.mocked(addListPost).mockRejectedValue(signedOut())
    renderAddToList()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Favourites' }))

    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith(...SIGNED_OUT_TOAST))
  })
})
