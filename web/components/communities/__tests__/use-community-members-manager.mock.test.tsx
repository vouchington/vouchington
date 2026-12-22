import { ApiError } from '@vouchington/api-client'
import { removeMember, transferOwnership, updateMemberRole } from '@/lib/api/client'
import { CommunityMembersManager } from '../community-members-manager'

import { act, fireEvent, render, screen, within, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CommunityMembersResponseBody } from '@/types/api-responses'
import { makeCommunity, makeCommunityMember } from '@/test-helpers/api-responses/communities'

const { mockBanMember, mockRefresh } = vi.hoisted(() => ({
  mockBanMember: vi.fn<VitestLooseMock>(),
  mockRefresh: vi.fn<() => void>(),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client'), () => ({
  banMember: mockBanMember,
  removeMember: vi.fn<VitestLooseMock>(),
  transferOwnership: vi.fn<VitestLooseMock>(),
  updateMemberRole: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/hooks/use-paginated-list'),
  () =>
    ({
      usePaginatedList: (data: CommunityMembersResponseBody) => ({
        pages: [data],
        loadMore: vi.fn<() => void>(),
      }),
    }) as unknown as typeof import('@/hooks/use-paginated-list'),
)

import { useCommunityMembersManager } from '../use-community-members-manager'

const emptyData: CommunityMembersResponseBody = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  community_members: {},
  users: {},
}

describe('useCommunityMembersManager.handleBan', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('bans a member, closes the dialog, and refreshes', async () => {
    mockBanMember.mockResolvedValueOnce({ community_ban: { id: 'b-1' } })
    const { result } = renderHook(() =>
      useCommunityMembersManager({
        community: makeCommunity(),
        currentUserMembership: null,
        data: emptyData,
      }),
    )

    await act(async () => {
      await result.current.handleBan('u-2', { reason: 'spam', expiresAt: undefined })
    })

    expect(mockBanMember).toHaveBeenCalledWith('test-community', 'u-2', {
      reason: 'spam',
      expiresAt: undefined,
    })
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled())
  })

  it('records an error when the ban fails', async () => {
    mockBanMember.mockRejectedValueOnce(new ApiError('ban failed', 422))
    const { result } = renderHook(() =>
      useCommunityMembersManager({
        community: makeCommunity(),
        currentUserMembership: null,
        data: emptyData,
      }),
    )

    await act(async () => {
      await result.current.handleBan('u-2')
    })

    expect(result.current.dialogError).toBe('ban failed')
  })
})

function renderMembers(role: 'member' | 'moderator' = 'member') {
  const member = makeCommunityMember({ role })
  render(
    <CommunityMembersManager
      community={makeCommunity()}
      currentUserMembership={makeCommunityMember({ role: 'owner', user_id: 'owner' })}
      data={{
        ...emptyData,
        results: [{ id: member.id, __entity_type: 'community_member' }],
        community_members: { [member.id]: member },
      }}
    />,
  )
}

describe('Member action errors', () => {
  it('keeps the reason and announces a failed ban inside the dialog', async () => {
    mockBanMember.mockRejectedValueOnce(new ApiError('Internal Server Error', 500))
    renderMembers()
    fireEvent.click(screen.getByRole('button', { name: 'Ban' }))
    const dialog = within(screen.getByRole('alertdialog'))
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'spam' } })
    fireEvent.click(dialog.getByRole('button', { name: /ban user/i }))
    expect(await dialog.findByRole('alert')).toHaveTextContent(/try again/i)
    expect(dialog.getByRole('textbox')).toHaveValue('spam')
  })

  it('shows a transfer refusal inside the dialog', async () => {
    vi.mocked(transferOwnership).mockRejectedValueOnce(new ApiError('No longer a moderator', 422))
    renderMembers('moderator')
    fireEvent.click(screen.getByRole('button', { name: /transfer ownership/i }))
    const dialog = within(screen.getByRole('alertdialog'))
    fireEvent.click(dialog.getByRole('button', { name: /transfer ownership/i }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('No longer a moderator')
  })

  it.each([
    ['Make moderator', updateMemberRole],
    ['Remove', removeMember],
  ] as const)('announces a failed %s in the affected row', async (name, request) => {
    vi.mocked(request).mockRejectedValueOnce(new ApiError('Internal Server Error', 500))
    renderMembers()
    const button = screen.getByRole('button', { name: new RegExp(`^${name}$`, 'i') })
    fireEvent.click(button)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/try again/i)
    expect(button.closest('[data-community-member-id]')).toContainElement(alert)
  })
})
