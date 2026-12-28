import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { toast } from 'sonner'
import { InviteRedemption } from '../invite-redemption'

const { mockRedeemInviteCode, decide, push } = vi.hoisted(() => ({
  decide: vi.fn<VitestLooseMock>(),
  push: vi.fn<VitestLooseMock>(),
  mockRedeemInviteCode: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client'), () => ({
  redeemInviteCode: mockRedeemInviteCode,
  decideCommunityInvite: decide,
}))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push }),
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(
  import('sonner'),
  () => ({ toast: { error: vi.fn<VitestLooseMock>() } }) as unknown as typeof import('sonner'),
)

describe('InviteRedemption', () => {
  it.each([
    ['Accept Invite', 'accept', 'club', '/communities/club'],
    ['Decline', 'decline', null, '/my/notifications'],
  ] as const)(
    'handles %s from a named notification',
    async (label, decision, communityId, destination) => {
      decide.mockResolvedValueOnce({ community_id: communityId })
      render(
        <InviteRedemption
          code='id-invitation'
          communityName='Makers'
        />,
      )
      expect(screen.getByText('You’re invited to join Makers.')).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: label }))
      await waitFor(() => expect(push).toHaveBeenCalledWith(destination))
      expect(decide).toHaveBeenCalledWith('invitation', decision)
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    },
  )

  it.each(['Accept Invite', 'Decline'])(
    'retires the actions after %s finds an unavailable invitation',
    async label => {
      decide.mockRejectedValueOnce(new ApiError('Invite not found or has expired', 404))
      render(<InviteRedemption code='id-gone' />)
      fireEvent.click(screen.getByRole('button', { name: label }))
      expect(
        await screen.findByRole('heading', { name: 'This invitation is no longer available.' }),
      ).toBeVisible()
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    },
  )

  it('keeps Accept idle while declining and lets the recipient retry a failed decline', async () => {
    const request = Promise.withResolvers<never>()
    decide.mockReturnValueOnce(request.promise)
    render(<InviteRedemption code='id-invitation' />)
    const accept = screen.getByRole('button', { name: 'Accept Invite' })
    const decline = screen.getByRole('button', { name: 'Decline' })
    fireEvent.click(decline)
    expect(accept).toBeDisabled()
    expect(accept).toHaveTextContent('Accept Invite')
    expect(accept).not.toHaveAttribute('aria-busy')
    expect(decline).toBeDisabled()
    expect(decline).toHaveAttribute('aria-busy', 'true')
    request.reject(new TypeError('Failed to fetch'))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Could not decline the invitation. Please try again.',
      ),
    )
    expect(accept).toBeEnabled()
    expect(decline).toBeEnabled()
    expect(decline).not.toHaveAttribute('aria-busy')
  })

  it('shows the server message when the invite cannot be redeemed', async () => {
    mockRedeemInviteCode.mockRejectedValueOnce(
      new ApiError('You are already a member of this community', 409),
    )
    render(<InviteRedemption code='abc' />)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('You are already a member of this community')
    })
  })

  it('shows the fallback for a network error', async () => {
    mockRedeemInviteCode.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    render(<InviteRedemption code='abc' />)
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith('Failed to redeem invite. Please try again.')
    })
  })
})
