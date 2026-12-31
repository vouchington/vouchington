import '@/test-helpers/components/shared/server-boundaries.mock-support'
import { captureException } from '@sentry/nextjs'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { makeAsideUser } from '@/test-helpers/aside-user'
import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { renderTopicNewsPage } from './topic-news-page'
import type { RssFeedItemsFeedResponseBody } from '@/types/rss-feed-items'
import { ApiError } from '@vouchington/api-client'

const { mockGetRssFeedItems } = vi.hoisted(() => ({
  mockGetRssFeedItems: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(async () => 'en'),
}))

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/components/feed/feed-view-toggle'), () => ({ FeedViewToggle: () => <div /> }))

vi.mock(import('@/lib/api/server'), () => ({
  getRssFeedItems: mockGetRssFeedItems,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue(null),
}))

vi.mock(
  import('@/components/feed/news-item-list'),
  () =>
    ({
      NewsItemList: ({
        nextPageEndpoint,
        nextPageParams,
        children,
      }: {
        data: RssFeedItemsFeedResponseBody
        nextPageEndpoint: string
        nextPageParams: Record<string, string | number>
        children?: React.ReactNode
      }) => (
        <div>
          <div>news list</div>
          <div>{nextPageEndpoint}</div>
          <div>{JSON.stringify(nextPageParams)}</div>
          {children}
        </div>
      ),
    }) as unknown as typeof import('@/components/feed/news-item-list'),
)

vi.mock(import('@/components/news/news-filters'), () => ({
  NewsFilters: () => <div>news filters</div>,
}))

vi.mock(
  import('@/components/rss-feed-items/rss-feed-item-modal'),
  () =>
    ({
      RssFeedItemModal: ({
        pathname,
        searchParams,
      }: {
        pathname: string
        searchParams: Record<string, string | string[] | undefined>
      }) => <div>{`modal:${pathname}:${JSON.stringify(searchParams)}`}</div>,
    }) as unknown as typeof import('@/components/rss-feed-items/rss-feed-item-modal'),
)

describe('renderTopicNewsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetRssFeedItems.mockReset()
    mockGetRssFeedItems.mockResolvedValue({
      results: [],
      page_info: {
        has_next_page: false,
        end_cursor: null,
        start_cursor: null,
      },
      rss_feed_items: {},
      rss_feed_item_elections: {},
    } satisfies RssFeedItemsFeedResponseBody)
  })

  function failingNews() {
    const started = Promise.withResolvers<void>()
    const auth = Promise.withResolvers<ReturnType<typeof makeAsideUser> | null>()
    vi.mocked(getCurrentUser, { partial: true }).mockReturnValueOnce(auth.promise)
    const error = new Error('news unavailable')
    mockGetRssFeedItems.mockImplementationOnce(async () => {
      started.resolve()
      throw error
    })
    const page = renderTopicNewsPage({
      stream: true,
      id: 'topic-1',
      pathname: '/topic/topic-1/news',
      searchParams: {},
    })
    return { page, error, started, auth }
  }

  it('reports a streamed failure once after sign-in resolves', async () => {
    const { page, error, started, auth } = failingNews()
    await Promise.all([page, started.promise.then(() => auth.resolve(makeAsideUser()))])
    expect(captureException).toHaveBeenCalledExactlyOnceWith(error, {
      tags: { context: 'topic-news' },
    })
  })

  it('propagates a signed-out failure without also reporting it locally', async () => {
    const { page, error, started, auth } = failingNews()
    await Promise.all([
      expect(page).rejects.toBe(error),
      started.promise.then(() => auth.resolve(null)),
    ])
    expect(captureException).not.toHaveBeenCalled()
  })

  it('fetches news by category_topic (items about this topic)', async () => {
    const ui = await renderTopicNewsPage({
      id: 'topic-1',
      pathname: '/topic/topic-1/news',
      searchParams: { rss_item: 'feed-1:test-guid-1' },
    })
    render(ui)

    expect(mockGetRssFeedItems).toHaveBeenCalledWith({
      searchParams: {
        category_topic: 'topic-1',
        limit: 25,
      },
    })
    expect(screen.getByText('news list')).toBeInTheDocument()
    expect(screen.getByText('/api/v1/rss-feed-items')).toBeInTheDocument()
    expect(
      screen.getByText(JSON.stringify({ category_topic: 'topic-1', limit: 25 })),
    ).toBeInTheDocument()
    expect(
      screen.getByText('modal:/topic/topic-1/news:{"rss_item":"feed-1:test-guid-1"}'),
    ).toBeInTheDocument()
  })

  it('renders recoverable hashtag search errors inline', async () => {
    mockGetRssFeedItems.mockRejectedValue(
      new ApiError('Bad Request', 400, { error: 'Topic #missing was not found' }),
    )

    const ui = await renderTopicNewsPage({
      id: 'topic-1',
      pathname: '/topic/topic-1/news',
      searchParams: { q: '#missing', rss_item: 'article' },
    })
    render(ui)

    expect(screen.getByText('Topic #missing was not found')).toBeInTheDocument()
    expect(screen.queryByText('news list')).toBeNull()
    expect(
      screen.getByText('modal:/topic/topic-1/news:{"q":"#missing","rss_item":"article"}'),
    ).toBeInTheDocument()
  })
})

describe('read ordering', () => {
  it('starts the signed-out news read before translations resolve', async () => {
    await renderWhileTranslationsPend(mockGetRssFeedItems, () =>
      renderTopicNewsPage({ id: 'topic-1', pathname: '/topic/a/news', searchParams: {} }),
    )

    expect(mockGetRssFeedItems).toHaveBeenCalled()
  })
})
