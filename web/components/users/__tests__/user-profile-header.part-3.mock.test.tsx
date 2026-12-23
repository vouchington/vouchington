import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { UserProfileHeader } from '../user-profile-header'
import type { User } from '@/types/user'

const mockNav = createNavMock()
let mockCurrentUser: User | null = null

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/components/shared/follow-button'), () => ({
  FollowButton: ({ onChange }: { onChange?: (isActive: boolean) => void }) => (
    <div data-testid='follow-button'>
      <button
        type='button'
        onClick={() => onChange?.(true)}
      >
        Complete follow
      </button>
      <button
        type='button'
        onClick={() => onChange?.(false)}
      >
        Complete unfollow
      </button>
    </div>
  ),
}))

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({ currentUser: mockCurrentUser }),
    }) as unknown as typeof import('@/lib/auth/context'),
)

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({ children, href }: { children: ReactNode; href: string }) => (
        <a href={href}>{children}</a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(import('@/components/shared/user-avatar'), () => ({
  UserAvatar: () => <div />,
}))

vi.mock(import('@/components/shared/rss-feed-link'), () => ({
  RssFeedLink: () => <div />,
}))

vi.mock(import('@/components/shared/user-account-badge'), () => ({
  UserAccountBadge: () => <div />,
}))

const user = {
  account_type: null,
  id: 'user-abc',
  username: 'alice',
  display_account: { name: 'Alice Example' },
  profile_image_id: null,
  roles: [],
} as User

describe('UserProfileHeader follow vouch refresh', () => {
  beforeEach(() => {
    mockNav.reset()
    mockCurrentUser = null
  })

  it('refreshes server-backed vouch context after a successful non-official follow', async () => {
    mockCurrentUser = { id: 'user-xyz' } as User
    render(<UserProfileHeader user={user} />)

    await screen.findByTestId('follow-button')
    fireEvent.click(screen.getByRole('button', { name: 'Complete follow' }))

    expect(mockNav.refresh).toHaveBeenCalledOnce()
  })

  it('does not refresh vouch context after a successful unfollow', async () => {
    mockCurrentUser = { id: 'user-xyz' } as User
    render(<UserProfileHeader user={user} />)

    await screen.findByTestId('follow-button')
    fireEvent.click(screen.getByRole('button', { name: 'Complete unfollow' }))

    expect(mockNav.refresh).not.toHaveBeenCalled()
  })

  it('does not refresh vouch context for an official account follow', async () => {
    mockCurrentUser = { account_type: 'official', id: 'user-xyz', roles: ['administrator'] } as User
    render(<UserProfileHeader user={user} />)

    await screen.findByTestId('follow-button')
    fireEvent.click(screen.getByRole('button', { name: 'Complete follow' }))

    expect(mockNav.refresh).not.toHaveBeenCalled()
  })
})

describe('UserProfileHeader Bluesky account', () => {
  it('links the verified handle to the profile by DID', () => {
    render(
      <UserProfileHeader
        user={user}
        blueskyAccount={{ did: 'did:plc:abc123', handle: 'alice.bsky.social' }}
      />,
    )

    expect(screen.getByRole('link', { name: 'Bluesky: @alice.bsky.social' })).toHaveAttribute(
      'href',
      'https://bsky.app/profile/did:plc:abc123',
    )
  })
})
