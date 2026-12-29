import { createNextLinkMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { COMMUNITY_MEMBERSHIP_CHANGED_EVENT } from '@/lib/communities/membership-event'
import JoinButton from '../join-button'
import type { CommunityMember } from '@/types/api-responses'
import type { User } from '@/types/user'

let mockCurrentUser: User | null = null

const mockRefresh = vi.hoisted(() => vi.fn<() => void>())
const mockPathname = vi.hoisted(() => ({ value: '/communities/test-slug' }))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh }),
      usePathname: () => mockPathname.value,
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('next/link'), () => createNextLinkMock())

const mockToastError = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(
  import('sonner'),
  () => ({ toast: { error: mockToastError } }) as unknown as typeof import('sonner'),
)

const mockJoinCommunity = vi.hoisted(() => vi.fn<VitestLooseMock>().mockResolvedValue({}))
const mockLeaveCommunity = vi.hoisted(() => vi.fn<VitestLooseMock>().mockResolvedValue({}))
vi.mock(import('@/lib/api/client'), () => ({
  joinCommunity: mockJoinCommunity,
  leaveCommunity: mockLeaveCommunity,
}))

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({
        currentUser: mockCurrentUser,
        isAuthenticated: mockCurrentUser !== null,
        logout: vi.fn<() => Promise<void>>(),
        setUser: vi.fn<(user: typeof mockCurrentUser) => void>(),
      }),
    }) as unknown as typeof import('@/lib/auth/context'),
)

const baseUser: User = { account_type: null, id: 'user-1', roles: ['user'] }

const activeMembership: CommunityMember = {
  __entity_type: 'community_member',
  id: 'member-1',
  community_id: 'community-1',
  user_id: 'user-1',
  role: 'member',
  created_at: '2024-01-01T00:00:00.000Z',
  updated_at: '2024-01-01T00:00:00.000Z',
  removed_at: null,
  approved_by_id: null,
  removed_by_id: null,
}

function clickMembership(action: 'Join' | 'Leave') {
  render(
    <JoinButton
      communitySlug='test-slug'
      visibility='public'
      membership={action === 'Leave' ? activeMembership : null}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: action }))
}

describe('JoinButton — signed out', () => {
  beforeEach(() => {
    mockJoinCommunity.mockReset()
    mockLeaveCommunity.mockReset()
    mockCurrentUser = null
  })

  it('renders a Join link pointing to /login?next= when no currentUser', () => {
    render(
      <JoinButton
        communitySlug='test-slug'
        visibility='public'
      />,
    )

    const link = screen.getByRole('link', { name: /join/i })
    expect(link).toBeInTheDocument()
    expect(link).toHaveAttribute(
      'href',
      `/login?next=${encodeURIComponent('/communities/test-slug')}`,
    )
    expect(link).toHaveAttribute('data-pw', 'join-button-signed-out')
  })

  it('offers neither Join nor a private ban link without the signed-in viewer', () => {
    render(
      <JoinButton
        communitySlug='test-slug'
        visibility='public'
        hasActiveBan
      />,
    )
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('encodes the current path into the next param', () => {
    mockPathname.value = '/communities/special-chars/here'
    render(
      <JoinButton
        communitySlug='special-chars'
        visibility='public'
      />,
    )

    const link = screen.getByRole('link', { name: /join/i })
    expect(link).toHaveAttribute(
      'href',
      `/login?next=${encodeURIComponent('/communities/special-chars/here')}`,
    )
    mockPathname.value = '/communities/test-slug'
  })
})

describe('JoinButton — signed in', () => {
  beforeEach(() => {
    mockRefresh.mockClear()
    mockToastError.mockClear()
    mockJoinCommunity.mockReset().mockResolvedValue({})
    mockLeaveCommunity.mockReset().mockResolvedValue({})
    mockCurrentUser = baseUser
  })

  it('links a banned viewer to their bans instead of offering Join', () => {
    render(
      <JoinButton
        communitySlug='test-slug'
        visibility='public'
        hasActiveBan
      />,
    )
    expect(screen.getByRole('link', { name: 'View your ban' })).toHaveAttribute('href', '/my/bans')
    expect(screen.queryByRole('button', { name: /^join$/i })).not.toBeInTheDocument()
  })

  it('renders Join button for non-member', () => {
    render(
      <JoinButton
        communitySlug='test-slug'
        visibility='public'
      />,
    )
    expect(screen.getByRole('button', { name: /^join$/i })).toBeInTheDocument()
  })

  it('renders Leave button for member', () => {
    render(
      <JoinButton
        communitySlug='test-slug'
        visibility='public'
        membership={activeMembership}
      />,
    )
    expect(screen.getByRole('button', { name: /leave/i })).toBeInTheDocument()
  })

  it('calls joinCommunity on Join click', async () => {
    clickMembership('Join')

    await waitFor(() => {
      expect(mockJoinCommunity).toHaveBeenCalledWith('test-slug')
    })
  })

  it('renders Apply to Join link for private communities when not a member', () => {
    render(
      <JoinButton
        communitySlug='private-slug'
        visibility='private'
      />,
    )
    const link = screen.getByRole('link', { name: /apply to join/i })
    expect(link).toBeInTheDocument()
    expect(link).toHaveAttribute('href', '/communities/private-slug/apply')
  })

  it('renders disabled Application Pending button when hasPendingApplication is true for private community non-member', () => {
    render(
      <JoinButton
        communitySlug='private-slug'
        visibility='private'
        hasPendingApplication
      />,
    )
    const btn = screen.getByRole('button', { name: /application pending/i })
    expect(btn).toBeInTheDocument()
    expect(btn).toBeDisabled()
    expect(btn).toHaveAttribute('data-pw', 'join-button-application-pending')
  })

  it('shows the join fallback when the request fails without an API error', async () => {
    mockJoinCommunity.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    clickMembership('Join')
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith('Failed to join community. Please try again.')
    })
  })

  it.each([403, 409])('refreshes the membership after a rejected join (%i)', async status => {
    mockJoinCommunity.mockRejectedValueOnce(new ApiError('Server message', status))
    clickMembership('Join')
    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        'You can’t join from this page. Check your membership and the community status.',
      ),
    )
    expect(mockRefresh).toHaveBeenCalledOnce()
  })

  it.each([
    [
      403,
      'COMMUNITY_APPROVED_MEMBERS_ONLY',
      'This community is temporarily limited to approved members.',
    ],
    [403, 'ACCOUNT_SUSPENDED', 'Your account has been suspended'],
    [403, 'BOT_CHALLENGE_REQUIRED', 'Complete the security verification to continue.'],
    [403, 'COMMUNITY_BANNED', 'You are banned from this community.'],
    [
      409,
      'COMMUNITY_MEMBERSHIP_LIMIT_REACHED',
      'This account has reached its community membership limit. It must leave an existing community before another membership can be added.',
    ],
  ] as const)('explains a %i rejection with %s', async (status, code, message) => {
    mockJoinCommunity.mockRejectedValueOnce(new ApiError('Server message', status, { code }))
    clickMembership('Join')
    await waitFor(() => expect(mockToastError).toHaveBeenLastCalledWith(message))
  })

  it('offers owners Transfer Ownership instead of Leave', () => {
    mockCurrentUser = baseUser
    render(
      <JoinButton
        communitySlug='test-slug'
        visibility='public'
        membership={{ ...activeMembership, role: 'owner' }}
      />,
    )
    expect(screen.queryByRole('button', { name: /leave/i })).toBeNull()
    expect(screen.getByRole('link', { name: /transfer ownership/i })).toHaveAttribute(
      'href',
      '/communities/test-slug/members',
    )
  })

  it.each([
    ['ACCOUNT_SUSPENDED', 'Your account has been suspended'],
    ['BOT_CHALLENGE_REQUIRED', 'Complete the security verification to continue.'],
    [undefined, 'Could not leave this community. Check your membership and the community status.'],
  ] as const)('explains Leave refusals with code %s', async (code, message) => {
    mockLeaveCommunity.mockRejectedValueOnce(new ApiError('Server message', 403, { code }))
    clickMembership('Leave')
    await waitFor(() => expect(mockToastError).toHaveBeenLastCalledWith(message))
  })

  it('notifies My Communities when another session already left', async () => {
    mockLeaveCommunity.mockRejectedValueOnce(new ApiError('Missing membership', 404))
    const changed = vi.fn<() => void>()
    window.addEventListener(COMMUNITY_MEMBERSHIP_CHANGED_EVENT, changed)
    try {
      clickMembership('Leave')
      await waitFor(() => expect(changed).toHaveBeenCalledOnce())
    } finally {
      window.removeEventListener(COMMUNITY_MEMBERSHIP_CHANGED_EVENT, changed)
    }
  })

  it('shows the server message when an owner cannot leave', async () => {
    mockLeaveCommunity.mockRejectedValueOnce(
      new ApiError('Owners cannot leave a community. Transfer ownership first.', 422),
    )
    clickMembership('Leave')
    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(
        'Owners cannot leave a community. Transfer ownership first.',
      )
    })
  })
})
