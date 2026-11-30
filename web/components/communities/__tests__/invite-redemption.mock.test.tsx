import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { toast } from 'sonner'
import { InviteRedemption } from '../invite-redemption'

const { mockRedeemInviteCode } = vi.hoisted(() => ({
  mockRedeemInviteCode: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client'), () => ({ redeemInviteCode: mockRedeemInviteCode }))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(
  import('sonner'),
  () => ({ toast: { error: vi.fn<VitestLooseMock>() } }) as unknown as typeof import('sonner'),
)

describe('InviteRedemption', () => {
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
