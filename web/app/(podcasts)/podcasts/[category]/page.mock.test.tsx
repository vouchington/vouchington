import { makeEmptyResponse, makeFeedResponse } from '@/test-helpers/app/podcast-feed-fixtures'
import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PodcastCategoryPage, { generateMetadata } from './page'
import type { ViewRssFeed } from '@/types/rss-feeds'

interface HeaderBag {
  get: (key: string) => string | null
}

const { mockGetRssFeeds, mockGetListSearchErrorMessage, mockGetCurrentUser, mockHeaders } =
  vi.hoisted(() => ({
    mockGetRssFeeds: vi.fn<VitestLooseMock>(),
    mockGetListSearchErrorMessage: vi.fn<VitestLooseMock>().mockReturnValue(null),
    mockGetCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue(null),
    mockHeaders: vi.fn<() => Promise<HeaderBag>>(),
  }))

vi.mock(
  import('next/headers'),
  () =>
    ({
      headers: mockHeaders,
    }) as unknown as typeof import('next/headers'),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/api/server/rss-feeds'), () => ({
  getRssFeeds: mockGetRssFeeds,
}))

vi.mock(
  import('@/lib/api/list-search-error'),
  () =>
    ({
      getListSearchErrorMessage: mockGetListSearchErrorMessage,
      isListSearchErrorResult: (v: unknown) =>
        v != null &&
        typeof v === 'object' &&
        'error' in v &&
        typeof (v as { error: unknown }).error === 'string',
    }) as unknown as typeof import('@/lib/api/list-search-error'),
)

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav>breadcrumbs</nav>,
}))

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

vi.mock(import('@/lib/seo/structured-data'), () => ({
  createCollectionPageSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))
vi.mock(import('@/lib/seo/structured-data-breadcrumbs'), () => ({
  createBreadcrumbSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))

vi.mock(import('@/components/shared/page-header'), () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

vi.mock(
  import('@/components/shared/empty-state'),
  () =>
    ({
      EmptyState: ({ title }: { title: string }) => <p>{title}</p>,
    }) as unknown as typeof import('@/components/shared/empty-state'),
)

vi.mock(import('@/components/shared/list-search-error'), () => ({
  ListSearchError: ({ message }: { message: string }) => <p data-pw='search-error'>{message}</p>,
}))

vi.mock(import('@/components/sources/rss-feed-list-item'), () => ({
  RssFeedListItem: ({ feed }: { feed: ViewRssFeed }) => (
    <div
      data-testid='rss-feed-list-item'
      data-pw='rss-feed-list-item'
    >
      {feed.title}
    </div>
  ),
}))

const technologyCategories = [
  { category_text: 'technology', topic_slug: 'technology', topic_id: 'topic' },
]

describe('PodcastCategoryPage', () => {
  beforeEach(() => {
    mockGetRssFeeds.mockReset()
    mockGetRssFeeds.mockImplementation(
      async ({ searchParams: { category } }: { searchParams: { category: string } }) =>
        makeFeedResponse([
          { categories: [{ category_text: category, topic_slug: category, topic_id: 'topic' }] },
        ]),
    )
    mockHeaders.mockResolvedValue({ get: () => null })
  })

  it('renders the category display name in the header', async () => {
    const ui = await PodcastCategoryPage({
      params: Promise.resolve({ category: 'technology' }),
      searchParams: Promise.resolve({}),
    })
    render(ui)
    expect(screen.getByText('Technology Podcasts')).toBeInTheDocument()
  })

  it('calls getRssFeeds with the category slug', async () => {
    await PodcastCategoryPage({
      params: Promise.resolve({ category: 'business' }),
      searchParams: Promise.resolve({}),
    })
    expect(mockGetRssFeeds).toHaveBeenCalledWith({
      searchParams: expect.objectContaining({ category: 'business', feed_type: 'podcast' }),
    })
  })

  it('renders podcast show cards for each result', async () => {
    mockGetRssFeeds.mockResolvedValue(
      makeFeedResponse([{ title: 'Tech Podcast', categories: technologyCategories }]),
    )
    const ui = await PodcastCategoryPage({
      params: Promise.resolve({ category: 'technology' }),
      searchParams: Promise.resolve({}),
    })
    render(ui)
    expect(screen.getByText('Tech Podcast')).toBeInTheDocument()
  })

  it.each(['019c64e6-f8e0-7000-8000-000000000003', 'tech-alias'])(
    'renders shows when the backend resolves %s to a different slug',
    async category => {
      mockGetRssFeeds.mockResolvedValue(
        makeFeedResponse([{ title: 'Tech Podcast', categories: technologyCategories }]),
      )
      render(
        await PodcastCategoryPage({
          params: Promise.resolve({ category }),
          searchParams: Promise.resolve({}),
        }),
      )
      expect(screen.getByText('Tech Podcast')).toBeInTheDocument()
      expect(mockGetRssFeeds).toHaveBeenCalledWith({
        searchParams: expect.objectContaining({ category }),
      })
    },
  )

  it('shows an empty state for a search within a known category', async () => {
    mockGetRssFeeds
      .mockResolvedValueOnce(makeFeedResponse([{ categories: technologyCategories }]))
      .mockResolvedValueOnce(makeEmptyResponse())
    const ui = await PodcastCategoryPage({
      params: Promise.resolve({ category: 'technology' }),
      searchParams: Promise.resolve({ q: 'missing' }),
    })
    render(ui)
    expect(screen.getByText('No Technology podcasts found')).toBeInTheDocument()
  })

  it('capitalizes hyphenated category names correctly', async () => {
    const ui = await PodcastCategoryPage({
      params: Promise.resolve({ category: 'true-crime' }),
      searchParams: Promise.resolve({}),
    })
    render(ui)
    expect(screen.getByText('True Crime Podcasts')).toBeInTheDocument()
  })

  it('passes q search param to getRssFeeds', async () => {
    await PodcastCategoryPage({
      params: Promise.resolve({ category: 'news' }),
      searchParams: Promise.resolve({ q: 'daily' }),
    })
    expect(mockGetRssFeeds).toHaveBeenCalledWith({
      searchParams: expect.objectContaining({ q: 'daily' }),
    })
  })

  it('shows a search error when getRssFeeds rejects with a recognisable error', async () => {
    mockGetRssFeeds
      .mockResolvedValueOnce(makeFeedResponse([{ categories: technologyCategories }]))
      .mockRejectedValueOnce(new Error('bad request'))
    mockGetListSearchErrorMessage.mockReturnValue('Invalid search parameters')
    const ui = await PodcastCategoryPage({
      params: Promise.resolve({ category: 'technology' }),
      searchParams: Promise.resolve({ q: 'missing' }),
    })
    render(ui)
    expect(screen.getByText('Invalid search parameters')).toBeInTheDocument()
  })

  it('renders RssFeedListItem for each result when results are non-empty', async () => {
    mockGetRssFeeds.mockResolvedValue(
      makeFeedResponse([
        { title: 'Tech Cast', categories: technologyCategories },
        { title: 'Dev Talk' },
      ]),
    )
    const ui = await PodcastCategoryPage({
      params: Promise.resolve({ category: 'technology' }),
      searchParams: Promise.resolve({}),
    })
    render(ui)
    const items = screen.getAllByTestId('rss-feed-list-item')
    expect(items).toHaveLength(2)
  })

  describe('generateMetadata', () => {
    it('rejects a category with no discoverable shows', async () => {
      mockGetRssFeeds.mockResolvedValue(makeEmptyResponse())
      await expect(
        generateMetadata({
          params: Promise.resolve({ category: 'other' }),
          searchParams: Promise.resolve({}),
        }),
      ).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    })

    it('builds a title from the category slug', async () => {
      const meta = await generateMetadata({
        params: Promise.resolve({ category: 'technology' }),
        searchParams: Promise.resolve({}),
      })
      expect(meta).toMatchObject({ title: expect.stringContaining('Technology') })
    })

    it('capitalises hyphenated category slugs in the metadata title', async () => {
      const meta = await generateMetadata({
        params: Promise.resolve({ category: 'true-crime' }),
        searchParams: Promise.resolve({}),
      })
      expect(meta).toMatchObject({ title: expect.stringContaining('True Crime') })
    })
  })
})
