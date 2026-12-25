import type { ReactNode } from 'react'
import { vi } from 'vitest'
import { Button } from '@/components/ui/button'

const { mockGetRssFeeds, mockGetListSearchErrorMessage } = vi.hoisted(() => ({
  mockGetRssFeeds: vi.fn<VitestLooseMock>(),
  mockGetListSearchErrorMessage: vi.fn<VitestLooseMock>().mockReturnValue(null),
}))

vi.mock(import('@/lib/api/server/rss-feeds'), () => ({
  getRssFeeds: mockGetRssFeeds,
}))

vi.mock(import('next/headers'), () => ({
  headers: vi.fn<VitestLooseMock>().mockResolvedValue({ get: () => null }),
  cookies: vi.fn<VitestLooseMock>().mockResolvedValue({ get: () => undefined }),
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
  createItemListSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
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

vi.mock(import('@/components/sources/add-source-button'), () => ({
  AddSourceButton: () => <Button type='button'>mock-add-source</Button>,
}))

export function makeEmptySourceListingResponse() {
  return {
    results: [],
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    topic_elections: {},
    hostname_elections: {},
    bookmarks: {},
    election_votes: {},
  }
}

export function makeSourceListingFeedResponse(
  feeds: { title?: string | null }[],
  defaultTitlePrefix: string,
) {
  const results = feeds.map((f, i) => ({
    id: `feed-${i}`,
    title: f.title ?? `${defaultTitlePrefix} ${i}`,
    topic: { id: `topic-${i}` },
    hostname: null,
    rss_feed_url: { id: `url-${i}`, url: 'https://example.com/feed.xml' },
    home_page_url: null,
  }))
  return {
    results,
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    topic_elections: {},
    hostname_elections: {},
    bookmarks: {},
    election_votes: {},
  }
}

export { mockGetListSearchErrorMessage, mockGetRssFeeds }
