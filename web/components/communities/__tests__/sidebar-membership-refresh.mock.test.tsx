import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import type { ReactNode } from 'react'
import JoinButton from '../join-button'
import { CommunitiesSidebarGroup } from '../communities-sidebar-group'
import { searchMyCommunities } from '@/lib/api/client/communities'
import { SidebarContent, SidebarProvider } from '@/components/ui/sidebar'
import {
  makeCommunitiesSearchResponse,
  makeCommunity,
} from '@/test-helpers/api-responses/communities'
import type { CommunitiesSearchResponseBody, CommunityMember } from '@/types/api-responses'
import type { User } from '@/types/user'

const server = vi.hoisted(() => ({ joined: false }))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: vi.fn<VitestLooseMock>() }),
      usePathname: () => '/communities/qa-club',
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        prefetch: _prefetch,
        ...props
      }: {
        children: ReactNode
        href: string
        prefetch?: boolean
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(
  import('@/lib/api/client'),
  () =>
    ({
      joinCommunity: vi.fn<VitestLooseMock>(async () => {
        server.joined = true
      }),
      leaveCommunity: vi.fn<VitestLooseMock>(async () => {
        server.joined = false
      }),
    }) as unknown as typeof import('@/lib/api/client'),
)

vi.mock(
  import('@/lib/api/client/communities'),
  () =>
    ({
      searchMyCommunities: vi.fn<() => Promise<CommunitiesSearchResponseBody>>(async () =>
        makeCommunitiesSearchResponse({
          communities: server.joined
            ? [makeCommunity({ id: 'community-qa', name: 'QA Club', slug: 'qa-club' })]
            : [],
          communityMetrics: {},
        }),
      ),
    }) as unknown as typeof import('@/lib/api/client/communities'),
)

const user: User = { account_type: null, id: 'user-1', roles: ['user'] }
vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({ currentUser: user, isAuthenticated: true }),
    }) as unknown as typeof import('@/lib/auth/context'),
)

function renderRailAndButton(membership: CommunityMember | null) {
  return render(
    <SidebarProvider>
      <SidebarContent>
        <CommunitiesSidebarGroup />
      </SidebarContent>
      <JoinButton
        communitySlug='qa-club'
        visibility='public'
        membership={membership}
      />
    </SidebarProvider>,
  )
}

describe('My Communities rail after Join and Leave', () => {
  beforeEach(() => {
    server.joined = false
  })

  it('adds the community on Join and removes it on Leave without a reload', async () => {
    renderRailAndButton(null)
    expect(screen.queryByRole('link', { name: /QA Club/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^join$/i }))
    expect(await screen.findByRole('link', { name: /QA Club/i })).toHaveAttribute(
      'href',
      '/communities/qa-club',
    )

    fireEvent.click(await screen.findByRole('button', { name: /^leave$/i }))
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /QA Club/i })).not.toBeInTheDocument()
    })
  })

  it('keeps the Leave refetch result when a slower mount fetch resolves after it', async () => {
    server.joined = true
    let resolveMount!: (value: CommunitiesSearchResponseBody) => void
    vi.mocked(searchMyCommunities).mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveMount = resolve
        }),
    )
    renderRailAndButton({
      __entity_type: 'community_member',
      id: 'member-1',
      community_id: 'community-qa',
      user_id: 'user-1',
      role: 'member',
      created_at: '2024-01-01T00:00:00.000Z',
      updated_at: '2024-01-01T00:00:00.000Z',
      removed_at: null,
      approved_by_id: null,
      removed_by_id: null,
    })

    fireEvent.click(screen.getByRole('button', { name: /^leave$/i }))
    await screen.findByRole('button', { name: /^join$/i })

    await act(async () => {
      resolveMount(
        makeCommunitiesSearchResponse({
          communities: [makeCommunity({ id: 'community-qa', name: 'QA Club', slug: 'qa-club' })],
          communityMetrics: {},
        }),
      )
    })
    expect(screen.queryByRole('link', { name: /QA Club/i })).not.toBeInTheDocument()
  })
})
