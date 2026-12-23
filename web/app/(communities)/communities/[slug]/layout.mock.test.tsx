import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToReadableStream } from 'react-dom/server.node'
import { notFound } from 'next/navigation'
import { ApiError } from '@vouchington/api-client'
import { CommunityRoster } from './community-roster'
import CommunityPage from './page'
import CommunityLayout from './layout'

const {
  mockPathname,
  mockPosts,
  mockGetCommunity,
  mockGetCommunityListItemCounts,
  mockGetCommunityMembers,
  mockGetCurrentUser,
} = vi.hoisted(() => ({
  mockPathname: vi.fn<() => string>(() => '/communities/rewards'),
  mockPosts: vi.fn<VitestLooseMock>(),
  mockGetCommunity: vi.fn<VitestLooseMock>(),
  mockGetCommunityListItemCounts: vi.fn<VitestLooseMock>(),
  mockGetCommunityMembers: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/headers'), () => ({
  headers: async () => new Headers({ 'x-pathname': mockPathname() }),
}))

vi.mock(import('@/components/news/news-history-slot'), () => ({
  NewsHistoryProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  NewsHistorySlot: () => null,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({ Breadcrumbs: () => null }))

vi.mock(import('next/navigation'), () => ({
  notFound: vi.fn<() => never>(() => {
    throw new Error('notFound')
  }),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunityPosts: mockPosts,
  getCommunityDetail: mockGetCommunity,
  getCommunityListItemCounts: mockGetCommunityListItemCounts,
  getCommunityMembers: mockGetCommunityMembers,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(() => Promise.resolve('en')),
}))

vi.mock(import('@/components/communities/community-header'), () => ({
  CommunityHeader: () => <div>community header</div>,
}))

vi.mock(import('@/components/communities/community-nav'), () => ({
  CommunityNav: ({ newsEnabled }) => <div>{newsEnabled ? 'News tab' : 'community nav'}</div>,
}))

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock(import('@/components/communities/community-feed'), () => ({
  CommunityFeed: () => <div>resolved feed</div>,
}))
vi.mock(import('@/components/posts/post-filters'), () => ({
  PostFilters: () => <div>filters</div>,
}))
vi.mock(import('@/components/seo/anonymous-structured-data-script'), () => ({
  AnonymousStructuredDataScript: async () => null,
}))

const communityData = {
  community: {
    id: 'community-1',
    name: 'Rewards',
    slug: 'rewards',
    markdown: null,
    visibility: 'public',
  },
  user: null,
  community_metrics: null,
  membership: null,
}

describe('CommunityLayout', () => {
  beforeEach(() => {
    mockGetCommunity.mockReset()
    mockGetCommunityListItemCounts.mockReset()
    mockGetCommunityMembers.mockReset()
    mockGetCurrentUser.mockReset()
    mockGetCommunity.mockResolvedValue(communityData)
    mockGetCurrentUser.mockResolvedValue(null)
    mockGetCommunityMembers.mockResolvedValue({
      results: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      community_members: {},
      users: {},
    })
  })

  it('does not swallow unexpected list count failures', async () => {
    const error = new ApiError('upstream failed', 500)
    mockGetCommunityListItemCounts.mockRejectedValue(error)

    await expect(
      CommunityLayout({
        params: Promise.resolve({ slug: 'rewards' }),
        children: <div>child</div>,
      }),
    ).rejects.toBe(error)
  })

  it('streams the header and filters before the posts request completes', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'member', roles: [] })
    mockGetCommunityListItemCounts.mockResolvedValue({ topic: 0, rss_feed: 0 })
    const posts = Promise.withResolvers<unknown>()
    mockPosts.mockReturnValueOnce(posts.promise)
    const params = Promise.resolve({ slug: 'rewards' })
    const children = await CommunityPage({ params })
    expect(mockPosts).toHaveBeenCalledOnce()
    const layout = await CommunityLayout({ params, children })
    const stream = await renderToReadableStream(layout)
    const [shell, complete] = stream.tee()
    const reader = shell.getReader()
    const first = new TextDecoder().decode((await reader.read()).value)
    expect(first).toContain('community header')
    expect(first).toContain('filters')
    expect(first).not.toContain('resolved feed')
    posts.resolve({ results: [] })
    await stream.allReady
    expect(await new Response(complete).text()).toContain('resolved feed')
    expect(mockPosts).toHaveBeenCalledOnce()
  })

  it('sends the signed-in header and child while News availability is pending', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'member', roles: [] })
    const counts = Promise.withResolvers<{ topic: number; rss_feed: number }>()
    mockGetCommunityListItemCounts.mockReturnValue(counts.promise)
    const layout = await CommunityLayout({
      params: Promise.resolve({ slug: 'rewards' }),
      children: <div>community content</div>,
    })
    expect(mockGetCommunityListItemCounts).toHaveBeenCalledWith('rewards')
    expect(mockGetCommunityMembers).toHaveBeenCalledTimes(2)
    const stream = await renderToReadableStream(layout)
    const reader = stream.getReader()
    const html = new TextDecoder().decode((await reader.read()).value)
    expect(html).toContain('community header')
    expect(html).toContain('community content')
    expect(html).not.toContain('News tab')
    counts.resolve({ topic: 1, rss_feed: 0 })
    await stream.allReady
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('News tab')
    expect(mockGetCommunityListItemCounts).toHaveBeenCalledOnce()
  })

  it('does not request counts or a roster for a pending applicant', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'applicant', roles: [] })
    mockGetCommunity.mockResolvedValue({
      ...communityData,
      community: { ...communityData.community, visibility: 'restricted' },
      has_pending_application: true,
    })
    await CommunityLayout({
      params: Promise.resolve({ slug: 'rewards' }),
      children: <div>pending</div>,
    })
    expect(mockGetCommunityListItemCounts).not.toHaveBeenCalled()
    expect(mockGetCommunityMembers).not.toHaveBeenCalled()
  })

  it('renders the layout once the community exists', async () => {
    mockGetCommunityListItemCounts.mockResolvedValue({ topic: 1, rss_feed: 0 })

    const result = await CommunityLayout({
      params: Promise.resolve({ slug: 'rewards' }),
      children: <div>child</div>,
    })

    expect(result).toBeDefined()
    expect(mockGetCommunityMembers).not.toHaveBeenCalled()
    await CommunityRoster({ slug: 'rewards' })
    expect(mockGetCommunityMembers).toHaveBeenCalledTimes(2)
  })

  it('keeps a signed-in settings roster failure inside the sidebar', async () => {
    mockPathname.mockReturnValueOnce('/communities/rewards/settings')
    mockGetCurrentUser.mockResolvedValue({ id: 'owner', roles: [] })
    mockGetCommunityListItemCounts.mockResolvedValue({ topic: 0, rss_feed: 0 })
    const failure = new ApiError('upstream failed', 500)
    mockGetCommunityMembers.mockRejectedValueOnce(failure)

    await CommunityLayout({ params: Promise.resolve({ slug: 'rewards' }), children: null })
    expect(mockGetCommunityMembers).not.toHaveBeenCalled()
    const roster = await CommunityRoster({ slug: 'rewards' })
    expect(roster).toMatchObject({ props: { role: 'alert' } })
  })

  it('follows an empty moderator page when later live moderators exist', async () => {
    mockGetCommunityMembers.mockImplementation(
      (_slug: string, options?: { searchParams?: { role?: string; after?: string } }) => {
        if (options?.searchParams?.role === 'moderator' && !options.searchParams.after) {
          return Promise.resolve({
            results: [],
            page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor-1' },
            community_members: {},
            users: {},
          })
        }
        return Promise.resolve({
          results: [{ __entity_type: 'community_member', id: 'member-2' }],
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
          community_members: { 'member-2': { id: 'member-2', user_id: 'user-2' } },
          users: {},
        })
      },
    )

    await CommunityRoster({ slug: 'rewards' })
    expect(mockGetCommunityMembers).toHaveBeenCalledWith('rewards', {
      searchParams: { role: 'moderator', limit: 20, after: 'cursor-1' },
    })
  })

  it('returns notFound before loading members when the community is missing', async () => {
    mockGetCommunity.mockResolvedValueOnce(null)

    await expect(
      CommunityLayout({
        params: Promise.resolve({ slug: 'missing' }),
        children: <div>child</div>,
      }),
    ).rejects.toThrow('notFound')

    expect(notFound).toHaveBeenCalledOnce()
    expect(mockGetCommunityListItemCounts).not.toHaveBeenCalled()
    expect(mockGetCommunityMembers).not.toHaveBeenCalled()
  })

  it.each([null, { application: { name: 'Private', markdown: null } }])(
    'keeps the staff shell when full detail is unavailable (%j)',
    async detail => {
      mockGetCommunity.mockResolvedValueOnce(detail)
      mockGetCurrentUser.mockResolvedValueOnce({ id: 'staff-1', roles: ['moderator'] })

      const result = await CommunityLayout({
        params: Promise.resolve({ slug: 'private-rewards' }),
        children: <div>analytics child</div>,
      })

      expect(result).toBeDefined()
      expect(mockGetCommunityListItemCounts).not.toHaveBeenCalled()
      expect(mockGetCommunityMembers).not.toHaveBeenCalled()
    },
  )
})
