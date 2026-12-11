import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import CommunityPage, { generateMetadata } from './page'
import { ApiError } from '@vouchington/api-client'

const { mockGetCommunity, mockGetCommunityPosts, mockCommunityFeed } = vi.hoisted(() => ({
  mockGetCommunity: vi.fn<VitestLooseMock>(),
  mockGetCommunityPosts: vi.fn<VitestLooseMock>(),
  mockCommunityFeed: vi.fn<VitestLooseMock>(
    ({ nextPageParams }: { nextPageParams: Record<string, string | number> }) => (
      <div>{JSON.stringify(nextPageParams)}</div>
    ),
  ),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      notFound: vi.fn<VitestLooseMock>(() => {
        throw new Error('notFound')
      }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/server'), () => ({
  getCommunity: mockGetCommunity,
  getCommunityPosts: mockGetCommunityPosts,
}))

vi.mock(import('@/components/communities/community-feed'), () => ({
  CommunityFeed: mockCommunityFeed,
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
        canCreatePost: true,
        allowReviewPosts: true,
        allowExperiencePosts: false,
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

  it('shows pending message and skips posts fetch when application is pending', async () => {
    mockGetCommunity.mockResolvedValue({ ...communityData, has_pending_application: true })

    const result = await CommunityPage({ params: Promise.resolve({ slug: 'Rewards' }) })

    expect(result).toBeTruthy()
    expect(mockGetCommunityPosts).not.toHaveBeenCalled()
  })

  it('calls notFound when the community is missing', async () => {
    mockGetCommunity.mockResolvedValue(null)

    await expect(CommunityPage({ params: Promise.resolve({ slug: 'Rewards' }) })).rejects.toThrow(
      'notFound',
    )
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
