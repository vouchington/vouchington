import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToReadableStream } from 'react-dom/server.node'
import { render, screen } from '@testing-library/react'
import CommunityPage, { generateMetadata } from './page'
import { captureException } from '@sentry/nextjs'
import { getTranslations } from '@/lib/i18n/get-translations'
import { ApiError } from '@vouchington/api-client'

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))

const { mockGetCommunity, mockGetCommunityPosts, mockCommunityFeed, mockViewer, mockContribution } =
  vi.hoisted(() => ({
    mockViewer: vi.fn<VitestLooseMock>(),
    mockContribution: vi.fn<VitestLooseMock>(),
    mockGetCommunity: vi.fn<VitestLooseMock>(),
    mockGetCommunityPosts: vi.fn<VitestLooseMock>(),
    mockCommunityFeed: vi.fn<VitestLooseMock>(
      ({
        nextPageParams,
        contributeActions,
      }: {
        nextPageParams: Record<string, string | number>
        contributeActions?: React.ReactNode
      }) => (
        <div>
          community posts{JSON.stringify(nextPageParams)}
          {contributeActions}
        </div>
      ),
    ),
  }))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`)
  },
  notFound: vi.fn<() => never>(() => {
    throw new Error('notFound')
  }),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getMyContributionStatus: mockContribution,
  getCommunityDetail: mockGetCommunity,
  getCommunityPosts: mockGetCommunityPosts,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockViewer }))

vi.mock(import('@/components/communities/community-feed'), () => ({
  CommunityFeed: mockCommunityFeed,
}))

vi.mock(import('@/components/communities/community-contribute-actions'), () => ({
  CommunityContributeActions: ({ allowReviewPosts, allowExperiencePosts }) => (
    <div>
      Start discussion{allowReviewPosts && ' or review'}
      {allowExperiencePosts && ' or experience'}
    </div>
  ),
}))

vi.mock(import('@/components/posts/post-filters'), () => ({
  PostFilters: () => <div>post filters</div>,
}))

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

const communityData = {
  community: {
    id: 'community-1',
    name: 'Rewards',
    slug: 'rewards',
    visibility: 'public',
    markdown: null,
    archived_at: null,
    should_allow_review_posts: true,
    should_allow_experience_posts: false,
  },
  membership: { removed_at: null },
}
const postsData = { results: [], page_info: { has_next_page: false }, posts: {}, posts_metrics: {} }

describe('CommunityPage', () => {
  beforeEach(() => {
    vi.mocked(captureException).mockClear()
    mockViewer.mockReset().mockResolvedValue(null)
    mockContribution.mockReset().mockResolvedValue(null)
    mockGetCommunity.mockReset()
    mockGetCommunityPosts.mockReset()
    mockGetCommunity.mockResolvedValue(communityData)
    mockGetCommunityPosts.mockResolvedValue(postsData)
  })

  it('keeps public communities indexable and private communities noindex', async () => {
    const params = Promise.resolve({ slug: 'rewards' })
    expect((await generateMetadata({ params })).robots).not.toMatchObject({ index: false })
    mockGetCommunity.mockResolvedValue({
      ...communityData,
      community: { ...communityData.community, visibility: 'private' },
    })
    expect((await generateMetadata({ params })).robots).toMatchObject({ index: false })
  })

  it('redirects a preview before loading any posts', async () => {
    mockGetCommunity.mockResolvedValue({ application: { name: 'Rewards', markdown: null } })
    await expect(CommunityPage({ params: Promise.resolve({ slug: 'rewards' }) })).rejects.toThrow(
      'redirect:/communities/rewards/apply',
    )
    expect(mockGetCommunityPosts).not.toHaveBeenCalled()
  })

  it('renders the community posts feed by default', async () => {
    const result = await CommunityPage({ params: Promise.resolve({ slug: 'rewards' }) })
    render(result)
    expect(mockGetCommunity).toHaveBeenCalledWith('rewards')
    expect(mockGetCommunityPosts).toHaveBeenCalled()
  })

  it('forwards URL query and sort params to community posts', async () => {
    const result = await CommunityPage({
      params: Promise.resolve({ slug: 'Rewards' }),
      searchParams: Promise.resolve({ q: 'cashback #cards', sort: 'hot' }),
    })
    render(result)

    expect(mockGetCommunityPosts).toHaveBeenCalledWith('Rewards', {
      searchParams: { limit: 25, sort: 'hot', q: 'cashback #cards' },
    })
    expect(mockCommunityFeed).toHaveBeenCalledWith(
      expect.objectContaining({
        communitySlug: 'rewards',
      }),
      undefined,
    )
  })

  it('forwards a selected time range and ignores an unsupported one', async () => {
    await CommunityPage({
      params: Promise.resolve({ slug: 'Rewards' }),
      searchParams: Promise.resolve({ time_range: '1y' }),
    })
    expect(mockGetCommunityPosts).toHaveBeenLastCalledWith('Rewards', {
      searchParams: { limit: 25, sort: 'new', time_range: '1y' },
    })

    await CommunityPage({
      params: Promise.resolve({ slug: 'Rewards' }),
      searchParams: Promise.resolve({ time_range: '1d' }),
    })
    expect(mockGetCommunityPosts).toHaveBeenLastCalledWith('Rewards', {
      searchParams: { limit: 25, sort: 'new' },
    })
  })

  it('defaults unsupported sorts to new', async () => {
    await CommunityPage({
      params: Promise.resolve({ slug: 'Rewards' }),
      searchParams: Promise.resolve({ sort: 'unsupported' }),
    })

    expect(mockGetCommunityPosts).toHaveBeenCalledWith('Rewards', {
      searchParams: { limit: 25, sort: 'new' },
    })
  })

  it('awaits posts for signed-out viewers without requesting contribution status', async () => {
    const started = Promise.withResolvers<void>()
    const posts = Promise.withResolvers<typeof postsData>()
    mockGetCommunityPosts.mockImplementationOnce(() => {
      started.resolve()
      return posts.promise
    })
    const page = CommunityPage({ params: Promise.resolve({ slug: 'rewards' }) })
    const failure = new ApiError('upstream failed', 500)
    const result = page.catch((err: unknown) => err)
    await started.promise
    posts.reject(failure)
    expect(await result).toBe(failure)
    expect(captureException).not.toHaveBeenCalled()
    expect(mockContribution).not.toHaveBeenCalled()
  })

  it.each(['posts', 'contribution'])(
    'reports a failed %s read once and keeps the filters',
    async section => {
      mockViewer.mockResolvedValue({ id: 'member', roles: [] })
      const failure = new Error('Unavailable')
      const read = section === 'posts' ? mockGetCommunityPosts : mockContribution
      read.mockRejectedValueOnce(failure)
      const page = await CommunityPage({ params: Promise.resolve({ slug: 'rewards' }) })
      const stream = await renderToReadableStream(page)
      await stream.allReady
      const html = await new Response(stream).text()
      const t = await getTranslations()
      expect(html).toContain('post filters')
      expect(html).toContain(t('extracted.app.error.somethingWentWrong_ab827e3f'))
      expect(html.includes('community posts')).toBe(section === 'contribution')
      expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
        tags: { context: `community-${section}` },
      })
    },
  )

  it('starts posts and contribution status together for an active private member', async () => {
    mockViewer.mockResolvedValue({ id: 'member', roles: [] })
    mockGetCommunity.mockResolvedValue({
      ...communityData,
      community: { ...communityData.community, visibility: 'private' },
    })
    const started = Promise.withResolvers<void>()
    const posts = Promise.withResolvers<typeof postsData>()
    mockGetCommunityPosts.mockImplementationOnce(() => {
      started.resolve()
      return posts.promise
    })
    const contributionStarted = Promise.withResolvers<void>()
    mockContribution.mockImplementationOnce(() => {
      contributionStarted.resolve()
      return Promise.resolve(null)
    })
    const page = CommunityPage({ params: Promise.resolve({ slug: 'rewards' }) })
    await Promise.all([started.promise, contributionStarted.promise])
    expect(mockContribution).toHaveBeenCalledWith({ action: 'discussion' })
    posts.resolve(postsData)
    await page
  })

  it('renders posts before contribution status resolves', async () => {
    mockViewer.mockResolvedValue({ id: 'member', roles: [] })
    const status = Promise.withResolvers<null>()
    mockContribution.mockReturnValue(status.promise)
    const page = await CommunityPage({ params: Promise.resolve({ slug: 'rewards' }) })
    const stream = await renderToReadableStream(page)
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    const shell = decoder.decode((await reader.read()).value)
    expect(shell).toContain('post filters')
    const html = decoder.decode((await reader.read()).value)
    expect(html).toContain('community posts')
    expect(html).toContain('Start discussion')
    expect(html).toContain('or review')
    expect(html).not.toContain('or experience')
    status.resolve(null)
    await stream.allReady
    expect(mockContribution).toHaveBeenCalledOnce()
    expect(mockGetCommunityPosts).toHaveBeenCalledOnce()
  })

  it('shows pending message and skips posts fetch when application is pending', async () => {
    mockViewer.mockResolvedValue({ id: 'applicant', roles: [] })
    mockGetCommunity.mockResolvedValue({
      ...communityData,
      community: { ...communityData.community, visibility: 'restricted' },
      membership: null,
      has_pending_application: true,
    })

    const result = await CommunityPage({ params: Promise.resolve({ slug: 'Rewards' }) })

    render(result)
    expect(screen.getByText(/Your application is pending review/)).toBeInTheDocument()
    expect(mockContribution).not.toHaveBeenCalled()
    expect(mockGetCommunityPosts).not.toHaveBeenCalled()
  })

  it('returns 404 without starting reads for a hidden private community', async () => {
    mockViewer.mockResolvedValue({ id: 'outsider', roles: [] })
    mockGetCommunity.mockResolvedValue(null)

    await expect(CommunityPage({ params: Promise.resolve({ slug: 'Rewards' }) })).rejects.toThrow(
      'notFound',
    )
    expect(mockGetCommunityPosts).not.toHaveBeenCalled()
    expect(mockContribution).not.toHaveBeenCalled()
  })

  it('renders recoverable hashtag search errors inline', async () => {
    mockGetCommunityPosts.mockRejectedValue(
      new ApiError('Bad Request', 400, { error: 'Topic #missing was not found' }),
    )

    const result = await CommunityPage({
      params: Promise.resolve({ slug: 'Rewards' }),
      searchParams: Promise.resolve({ q: '#missing' }),
    })

    render(result)
    expect(screen.getByText('Topic #missing was not found')).toBeInTheDocument()
  })
})
