import { ApiError } from '@vouchington/api-client'
import { fireEvent, render, screen } from '@testing-library/react'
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
    expect(await screen.findByText(shown)).toBeInTheDocument()
    expect(screen.getByLabelText(/or username/i)).toHaveValue('someuser')
  })

  it('keeps the invite and shows a translated message when revoking fails', async () => {
    vi.mocked(revokeInvite).mockRejectedValueOnce(new ApiError('Internal Server Error', 500))
    renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(await screen.findByText('Failed to revoke invite')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeEnabled()
  })
})
