import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeCommunityInvite } from '@/test-helpers/api-responses/communities'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client'), () => ({
  sendInvite: vi.fn<VitestLooseMock>(),
  revokeInvite: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/components/shared/infinite-scroll'), () => ({
  InfiniteScroll: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

import { revokeInvite, sendInvite } from '@/lib/api/client'
import { InviteManager } from '../invite-manager'

const mockNav = createNavMock()

function renderManager() {
  render(
    <InviteManager
      data={{
        results: [{ __entity_type: 'community_invite', id: 'invite-1' }],
        page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        users: {},
        community_invites: { 'invite-1': makeCommunityInvite() },
      }}
      communitySlug='c-slug'
    />,
  )
}

describe('InviteManager errors', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it.each([
    [500, 'Internal Server Error', 'Failed to send invite'],
    [422, 'User is already a member', 'User is already a member'],
  ])('shows the right message when sending answers %i', async (status, reason, shown) => {
    vi.mocked(sendInvite).mockRejectedValueOnce(new ApiError(reason, status))
    renderManager()
    fireEvent.change(screen.getByLabelText(/or username/i), { target: { value: 'someuser' } })
    fireEvent.click(screen.getByRole('button', { name: /send invite/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(shown)
    expect(screen.getByLabelText(/or username/i)).toHaveValue('someuser')
  })

  it('locks the recipient while the invite is being sent', async () => {
    const send = Promise.withResolvers<never>()
    vi.mocked(sendInvite).mockReturnValueOnce(send.promise)
    renderManager()
    const username = screen.getByLabelText(/or username/i)
    fireEvent.change(username, { target: { value: 'someuser' } })
    fireEvent.click(screen.getByRole('button', { name: /send invite/i }))

    expect(username).toBeDisabled()
    expect(screen.getByLabelText('Email address')).toBeDisabled()
    send.reject(new ApiError('User is already a member', 422))
    await waitFor(() => expect(username).toBeEnabled())
    expect(username).toHaveValue('someuser')
  })

  it('keeps the invite and shows a translated message when revoking fails', async () => {
    vi.mocked(revokeInvite).mockRejectedValueOnce(new ApiError('Internal Server Error', 500))
    renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to revoke invite')
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeEnabled()
  })
})
