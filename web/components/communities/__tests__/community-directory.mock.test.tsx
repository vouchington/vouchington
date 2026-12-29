import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/lib/auth/context'
import { getPaginatedPage, joinCommunity } from '@/lib/api/client'
import {
  makeCommunitiesSearchResponse,
  makeCommunity,
  makeCommunityMember,
} from '@/test-helpers/api-responses/communities'
import { createNextDynamicMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { CommunityList } from '../community-list'

vi.mock(import('next/dynamic'), () => createNextDynamicMock())
// Track the dynamic boundary while exercising the real membership action and focus handoff.
vi.mock(import('../join-button'), { spy: true })
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: vi.fn<() => void>() }),
      usePathname: () => '/communities',
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client'), () => ({
  getPaginatedPage: vi.fn<VitestLooseMock>(),
  joinCommunity: vi.fn<typeof joinCommunity>(),
}))

describe('Community directory membership refresh', () => {
  afterEach(() => {
    vi.resetAllMocks()
  })

  it.each([true, false])(
    'retries a failed second page after a rejected Join (has more pages: %s)',
    async hasMore => {
      const first = makeCommunitiesSearchResponse({
        communities: [makeCommunity({ archived_at: '2026-01-01T00:00:00Z' })],
        pageInfo: { has_next_page: true, start_cursor: null, end_cursor: 'first' },
      })
      const later = makeCommunity({
        id: 'second',
        name: 'Travel',
        slug: 'travel',
        visibility: 'public',
      })
      const second = makeCommunitiesSearchResponse({
        communities: [later],
        pageInfo: {
          has_next_page: hasMore,
          start_cursor: null,
          end_cursor: hasMore ? 'second' : null,
        },
      })
      const membership = makeCommunityMember({ community_id: later.id })
      const replay = Promise.withResolvers<never>()
      vi.mocked(getPaginatedPage)
        .mockResolvedValueOnce(second)
        .mockResolvedValueOnce(first)
        .mockReturnValueOnce(replay.promise)
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(
          makeCommunitiesSearchResponse({
            communities: [later],
            communityMemberships: { [later.id]: membership },
          }),
        )
      vi.mocked(joinCommunity).mockRejectedValueOnce(new ApiError('Already joined', 409))
      const currentUser = { id: membership.user_id, roles: ['user'], account_type: null }

      render(
        <AuthContext value={{ currentUser, isAuthenticated: true }}>
          <CommunityList
            data={first}
            nextPageEndpoint='/api/v1/communities'
            nextPageParams={{ sort: 'name' }}
          />
        </AuthContext>,
      )
      fireEvent.click(screen.getByRole('button', { name: /load more/i }))
      fireEvent.click(await screen.findByRole('button', { name: 'Join' }))
      await waitFor(() => expect(getPaginatedPage).toHaveBeenCalledTimes(3))
      const footer = screen.queryByRole('button', { name: /load more|loading/i })
      expect(footer?.hasAttribute('disabled')).toBe(hasMore ? true : undefined)
      replay.reject(new TypeError('offline'))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled())
      expect(screen.getByRole('link', { name: 'Travel' })).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
      expect(getPaginatedPage).toHaveBeenNthCalledWith(4, '/api/v1/communities', { sort: 'name' })
      await waitFor(() => expect(screen.getByRole('button', { name: 'Leave' })).toBeEnabled())
      expect(joinCommunity).toHaveBeenCalledOnce()
    },
  )
})
