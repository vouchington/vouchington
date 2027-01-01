import '@/test-helpers/components/shared/markdown-highlighter.mock-support'
import '@/test-helpers/components/shared/server-boundaries.mock-support'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import '@/test-helpers/i18n/mock-json-messages'
import { createElement, type ComponentType, type ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { createItemListSchema } from '@/lib/seo/structured-data'
import { makeRssFeedItemsFeedResponse } from '@/test-helpers/api-responses/rss-feed-items'
import NewsPage from './page'

const { mockGetCurrentUser, mockGetRssFeedItems, receiveFeed } = vi.hoisted(() => ({
  receiveFeed: vi.fn<(data: unknown) => void>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetRssFeedItems: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server/hacker-news-config'), () => ({
  getHackerNewsConfig: vi
    .fn<typeof import('@/lib/api/server/hacker-news-config').getHackerNewsConfig>()
    .mockResolvedValue({ references_visible: true, post_time_range_cap: '1y' }),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getRssFeedItems: mockGetRssFeedItems,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(
  import('@/components/asides/discovery-asides'),
  () =>
    ({
      DiscoveryAsides: () => null,
    }) as unknown as typeof import('@/components/asides/discovery-asides'),
)

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({
    children,
    aside,
  }: {
    children: ReactNode
    aside?: ComponentType | ReactNode
    showFooter?: boolean
    mobileHidden?: boolean
  }) => (
    <div>
      {typeof aside === 'function' ? createElement(aside) : null}
      {children}
    </div>
  ),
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
  createItemListSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))
vi.mock(import('@/lib/seo/structured-data-breadcrumbs'), () => ({
  createBreadcrumbSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))

vi.mock(import('@/components/news/news-filters'), () => ({
  NewsFilters: () => <div>news filters</div>,
}))

vi.mock(import('@/components/feed/feed-view-toggle'), () => ({
  FeedViewToggle: () => <div>feed view toggle</div>,
}))

vi.mock(import('@/components/news/news-item-cluster-list'), () => ({
  NewsItemClusterList: ({ data, nextPageParams }) => {
    receiveFeed(data)
    return <div>{JSON.stringify(nextPageParams)}</div>
  },
}))

vi.mock(
  import('@/components/rss-feed-items/rss-feed-item-modal'),
  () =>
    ({
      RssFeedItemModal: ({ searchParams }: { searchParams: Record<string, string> }) =>
        searchParams.rss_item ? <dialog open>{searchParams.rss_item}</dialog> : null,
    }) as unknown as typeof import('@/components/rss-feed-items/rss-feed-item-modal'),
)

vi.mock(import('@/components/shared/page-header'), () => ({
  PageHeader: () => <h1>News</h1>,
}))

vi.mock(import('@/components/sources/add-source-button'), () => ({
  AddSourceButton: () => <button type='button'>mock-add-source</button>,
}))

describe('NewsPage', () => {
  beforeEach(() => {
    mockGetCurrentUser.mockReset()
    mockGetRssFeedItems.mockReset()
    mockGetCurrentUser.mockResolvedValue(null)
    mockGetRssFeedItems.mockResolvedValue(makeRssFeedItemsFeedResponse({ rssFeedItems: [] }))
  })

  it('only passes listing data to the client while retaining the cursor, bodies and viewer bookmarks', async () => {
    const listing = makeRssFeedItemsFeedResponse({
      pageInfo: { has_next_page: true, start_cursor: null, end_cursor: 'more' },
    })
    const bookmarks = { [listing.results[0]!.id]: { save: true } }
    const contentHtml = { [listing.results[0]!.id]: '<p>Body</p>' }
    mockGetRssFeedItems.mockResolvedValue({
      ...listing,
      bookmarks,
      rss_feed_item_content_html: contentHtml,
      posts_metrics: {},
      rss_feed_bookmarks: { source: { follow: true } },
    })
    render(await NewsPage({ searchParams: Promise.resolve({}) }))
    expect(receiveFeed).toHaveBeenLastCalledWith({
      ...listing,
      bookmarks,
      rss_feed_item_content_html: contentHtml,
    })
  })

  it('renders the feed view toggle on the news page', async () => {
    const ui = await NewsPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(screen.getByText('feed view toggle')).toBeInTheDocument()
  })

  it('renders the page heading', async () => {
    const ui = await NewsPage({ searchParams: Promise.resolve({}) })
    render(ui)
    expect(createBreadcrumbSchema).toHaveBeenCalledWith(
      expect.arrayContaining([
        { nameKey: 'extracted.shared.browsePageHeader.news_69752f23', path: '/news' },
      ]),
      expect.any(Function),
    )
    expect(screen.getByText('News')).toBeInTheDocument()
  })

  it('preserves legacy topics query params for bookmarked news URLs', async () => {
    await NewsPage({
      searchParams: Promise.resolve({ q: 'travel', topics: 'topic-1,topic-2' }),
    })

    expect(mockGetRssFeedItems).toHaveBeenCalledWith({
      searchParams: {
        q: 'travel',
        topics: 'topic-1,topic-2',
        media_type: 'article',
        limit: 25,
      },
    })
  })

  it('preserves repeated legacy topics query params for bookmarked news URLs', async () => {
    await NewsPage({
      searchParams: Promise.resolve({ topics: ['topic-1', 'topic-2'] }),
    })

    expect(mockGetRssFeedItems).toHaveBeenCalledWith({
      searchParams: {
        topics: 'topic-1,topic-2',
        media_type: 'article',
        limit: 25,
      },
    })
  })

  it('includes a resolved feed item in the item list schema', async () => {
    mockGetRssFeedItems.mockResolvedValue({
      results: [{ id: 'result-1', entity_id: 'item-1' }],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      rss_feed_items: {
        'item-1': {
          data: { title: 'Open banking guide' },
          url: { url: 'https://example.com/open-banking' },
          rss_feed: { title: 'Wire' },
        },
      },
      rss_feed_item_elections: {},
    })

    await NewsPage({ searchParams: Promise.resolve({}) })

    expect(createItemListSchema).toHaveBeenCalledWith(
      [{ name: 'Open banking guide', url: 'https://example.com/open-banking' }],
      'News',
    )
  })

  it('opens the selected history article alongside an invalid news search', async () => {
    mockGetRssFeedItems.mockRejectedValue(
      new ApiError('bad query', 422, { message: 'Query is invalid' }),
    )

    const article = '019745aa-9f55-7123-8888-123456789010'
    const ui = await NewsPage({ searchParams: Promise.resolve({ q: '???', rss_item: article }) })
    render(ui)

    expect(screen.getByText('Query is invalid')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveTextContent(article)
  })
})
