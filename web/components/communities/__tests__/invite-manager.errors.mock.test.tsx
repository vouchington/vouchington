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
  getPaginatedPage: vi.fn<VitestLooseMock>(),
  revokeInvite: vi.fn<VitestLooseMock>(),
}))

import { getPaginatedPage, revokeInvite, sendInvite } from '@/lib/api/client'
import { InviteManager } from '../invite-manager'

const mockNav = createNavMock()

function renderManager(ids = ['invite-1']) {
  render(
    <InviteManager
      data={{
        results: ids.map(id => ({ __entity_type: 'community_invite', id })),
        page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        users: {},
        community_invites: Object.fromEntries(ids.map(id => [id, makeCommunityInvite({ id })])),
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

  it.each([0, 1])('keeps the other revoke busy when row %i finishes first', async first => {
    const requests = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
    vi.mocked(revokeInvite)
      .mockReturnValueOnce(requests[0]!.promise)
      .mockReturnValueOnce(requests[1]!.promise)
    renderManager(['invite-1', 'invite-2'])
    const buttons = screen.getAllByRole('button', { name: 'Revoke' })
    fireEvent.click(buttons[0]!)
    fireEvent.click(buttons[1]!)
    expect(buttons[0]).toBeDisabled()
    expect(buttons[1]).toBeDisabled()

    requests[first]!.resolve()
    await waitFor(() => expect(buttons[first]).not.toBeInTheDocument())
    const pending = buttons[1 - first]!
    expect(pending).toBeDisabled()
    fireEvent.click(pending)
    expect(revokeInvite).toHaveBeenCalledTimes(2)
    requests[1 - first]!.reject(new ApiError('Offline', 500))
    await waitFor(() => expect(pending).toBeEnabled())
  })

  it('keeps the new code after revoking another invite or a failed revoke, then clears it on success', async () => {
    vi.mocked(sendInvite).mockResolvedValueOnce({
      community_invite: { ...makeCommunityInvite(), code: 'temporary-code' },
    })
    vi.mocked(revokeInvite)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError('Offline', 500))
      .mockResolvedValueOnce(undefined)
    renderManager(['invite-1', 'invite-2'])
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'tests+ac1b3d0e@voucha.ai' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send Invite' }))
    const notice = await screen.findByText('temporary-code')
    const [current, other] = screen.getAllByRole('button', { name: 'Revoke' })
    fireEvent.click(other!)
    await waitFor(() => expect(other).not.toBeInTheDocument())
    expect(notice).toBeVisible()
    fireEvent.click(current!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to revoke invite')
    expect(notice).toBeVisible()
    fireEvent.click(current!)
    await waitFor(() => expect(notice).not.toBeInTheDocument())
  })

  it('retains a valid code until another send succeeds', async () => {
    const attempt = Promise.withResolvers<never>()
    vi.mocked(sendInvite)
      .mockResolvedValueOnce({ community_invite: { ...makeCommunityInvite(), code: 'original' } })
      .mockReturnValueOnce(attempt.promise)
      .mockResolvedValueOnce({
        community_invite: { ...makeCommunityInvite(), code: 'replacement' },
      })
    renderManager()
    const email = screen.getByLabelText('Email address')
    const send = screen.getByRole('button', { name: 'Send Invite' })
    fireEvent.change(email, { target: { value: 'tests+abc123@voucha.ai' } })
    fireEvent.click(send)
    const notice = await screen.findByText('original')
    fireEvent.change(email, { target: { value: 'tests+def456@voucha.ai' } })
    fireEvent.click(send)
    expect(notice).toBeVisible()
    attempt.reject(new ApiError('Offline', 500))
    await waitFor(() => expect(send).toBeEnabled())
    expect(notice).toBeVisible()
    fireEvent.click(send)
    expect(await screen.findByText('replacement')).toBeVisible()
    expect(screen.queryByText('original')).not.toBeInTheDocument()
  })

  it('retires a decided invitation immediately and shows localized recovery', async () => {
    vi.mocked(revokeInvite).mockRejectedValueOnce(new ApiError('already decided', 422))
    renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This invitation is no longer available.',
    )
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
    expect(screen.queryByText('Pending')).not.toBeInTheDocument()
  })

  it.each([false, true])('retries a failed status refresh with another page: %s', async hasMore => {
    const first = {
      results: [{ __entity_type: 'community_invite' as const, id: 'invite-1' }],
      users: {},
      page_info: { has_next_page: true, start_cursor: null, end_cursor: 'continue' },
      community_invites: {
        'invite-1': makeCommunityInvite({ revoked_at: '2026-05-24T00:00:00.000Z' }),
      },
    }
    const invite = makeCommunityInvite({ id: 'invite-2' })
    const second = {
      results: [{ __entity_type: 'community_invite' as const, id: invite.id }],
      users: {},
      page_info: {
        has_next_page: hasMore,
        start_cursor: null,
        end_cursor: hasMore ? 'next' : null,
      },
      community_invites: { [invite.id]: invite },
    }
    vi.mocked(getPaginatedPage)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce({
        ...second,
        community_invites: { [invite.id]: { ...invite, accepted_at: '2026-05-25T00:00:00.000Z' } },
      })
    vi.mocked(revokeInvite).mockRejectedValueOnce(new ApiError('already decided', 422))
    render(
      <InviteManager
        data={first}
        communitySlug='c-slug'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Accepted')).toBeVisible()
    expect(revokeInvite).toHaveBeenCalledTimes(1)
    expect(getPaginatedPage).toHaveBeenNthCalledWith(4, '/api/v1/communities/c-slug/invites', {})
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
  })

  it('keeps the invite and shows a translated message when revoking fails', async () => {
    vi.mocked(revokeInvite).mockRejectedValueOnce(new ApiError('Internal Server Error', 500))
    renderManager()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to revoke invite')
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeEnabled()
  })
})
