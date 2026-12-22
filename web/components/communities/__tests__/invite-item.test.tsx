import { makeCommunityInvite as makeInvite } from '@/test-helpers/api-responses/communities'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { InviteItem } from '../invite-item'

describe('InviteItem', () => {
  it('links a username invite to the profile', () => {
    render(
      <InviteItem
        invite={makeInvite({ invited_user_id: 'user-2', invited_email: null })}
        recipient={{ id: 'user-2', username: 'river' }}
        loading={false}
        onRevoke={vi.fn<(inviteId: string) => void>()}
      />,
    )
    expect(screen.getByRole('link', { name: '@river' })).toHaveAttribute('href', '/user/river')
  })

  it('links an account without a username without showing its ID', () => {
    render(
      <InviteItem
        invite={makeInvite({ invited_user_id: 'user-2', invited_email: null })}
        recipient={{ id: 'user-2', username: null }}
        loading={false}
        onRevoke={vi.fn<(inviteId: string) => void>()}
      />,
    )
    expect(screen.getByRole('link', { name: 'Unknown user' })).toHaveAttribute(
      'href',
      '/user/user-2',
    )
  })

  it('labels a deleted recipient without linking to a missing account', () => {
    render(
      <InviteItem
        invite={makeInvite({ invited_user_id: 'user-2', invited_email: null })}
        loading={false}
        onRevoke={vi.fn<(inviteId: string) => void>()}
      />,
    )
    expect(screen.getByText('Deleted user')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('renders pending invites with a revoke action', () => {
    const onRevoke = vi.fn<(inviteId: string) => void>()
    render(
      <InviteItem
        invite={makeInvite({ invited_email: 'river@example.test', invited_user_id: null })}
        loading={false}
        onRevoke={onRevoke}
      />,
    )

    expect(screen.getByText('river@example.test')).toBeInTheDocument()
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.getByText(/^Sent /)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(onRevoke).toHaveBeenCalledWith('invite-1')
  })

  it.each([
    ['Revoked', { revoked_at: '2026-05-24T00:00:00.000Z' }],
    ['Accepted', { accepted_at: '2026-05-24T00:00:00.000Z' }],
    ['Declined', { declined_at: '2026-05-24T00:00:00.000Z' }],
  ])('renders %s status without revoke action', (label, overrides) => {
    render(
      <InviteItem
        invite={makeInvite(overrides)}
        loading={false}
        onRevoke={vi.fn<(inviteId: string) => void>()}
      />,
    )

    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revoke' })).not.toBeInTheDocument()
  })
})
