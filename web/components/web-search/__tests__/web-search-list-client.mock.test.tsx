import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSearchListClient } from '../web-search-list-client'
import type { WebSearchResponseBody } from '@/types/api-responses'

const { mockUsePaginatedList } = vi.hoisted(() => ({
  mockUsePaginatedList: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/hooks/use-paginated-list'), () => ({
  usePaginatedList: mockUsePaginatedList,
}))

vi.mock(import('@/components/shared/paginated-list-footer'), () => ({
  PaginatedListFooter: () => <div />,
}))

vi.mock(import('@/components/web-search/web-search-result-item'), () => ({
  WebSearchResultItem: ({
    result,
    vouch,
  }: {
    result: { url: { url: string } }
    vouch: { vouches: { count: number } }
  }) => (
    <div
      data-testid='web-search-result-item'
      data-count={vouch.vouches.count}
    >
      {result.url.url}
    </div>
  ),
}))

const PAGE_INFO = { has_next_page: false, end_cursor: null, start_cursor: null }

const EMPTY_DATA: WebSearchResponseBody = {
  results: [],
  page_info: PAGE_INFO,
}

const mockUrl = {
  __entity_type: 'url' as const,
  id: 'url-1',
  url: 'https://example.com/page',
  pathname: '/page',
  search_params: {},
  canonical_url_id: null,
  hostname: {
    __entity_type: 'hostname' as const,
    id: 'h1',
    hostname: 'example.com',
    topic_id: null,
  },
}

const DATA_WITH_RESULTS: WebSearchResponseBody = {
  results: [
    {
      url: mockUrl,
      title: null,
      description: null,
      snippet: null,
      match_type: 'content',
      vouches: { count: 0, count_capped: false, viewer_vouch_url_id: null },
      endorsements: [],
    },
  ],
  page_info: PAGE_INFO,
}

describe('WebSearchListClient', () => {
  beforeEach(() => {
    mockUsePaginatedList.mockReset()
  })

  it('renders empty state when results are empty', () => {
    mockUsePaginatedList.mockReturnValue({
      pages: [EMPTY_DATA],
      hasNextPage: false,
      endCursor: null,
      loadMore: vi.fn<() => void>(),
      fetchError: null,
      clearError: vi.fn<() => void>(),
    })
    render(
      <WebSearchListClient
        initialData={EMPTY_DATA}
        query='test'
        scope='web'
      />,
    )
    expect(screen.getByText('No results found')).toBeInTheDocument()
  })

  it('renders result items when results are present', () => {
    mockUsePaginatedList.mockReturnValue({
      pages: [DATA_WITH_RESULTS],
      hasNextPage: false,
      endCursor: null,
      loadMore: vi.fn<() => void>(),
      fetchError: null,
      clearError: vi.fn<() => void>(),
    })
    render(
      <WebSearchListClient
        initialData={DATA_WITH_RESULTS}
        query='test'
        scope='web'
      />,
    )
    expect(screen.getAllByTestId('web-search-result-item')).toHaveLength(1)
    expect(screen.getByText('https://example.com/page')).toBeInTheDocument()
  })

  it('applies dialog changes to a canonical page loaded by scrolling', () => {
    const later = {
      ...DATA_WITH_RESULTS.results[0]!,
      url: {
        ...mockUrl,
        id: 'variant',
        canonical_url_id: 'canonical',
        url: 'https://example.com/later',
      },
    }
    mockUsePaginatedList.mockReturnValue({
      pages: [DATA_WITH_RESULTS, { results: [later], page_info: PAGE_INFO }],
      hasNextPage: false,
      endCursor: null,
    })
    render(
      <WebSearchListClient
        initialData={DATA_WITH_RESULTS}
        query='test'
        scope='web'
      />,
    )
    fireEvent(
      window,
      new CustomEvent('url-vouch-changed', {
        detail: {
          url_id: 'canonical',
          vouches: { count: 1, count_capped: false, viewer_vouch_url_id: 'canonical' },
        },
      }),
    )
    expect(screen.getByText(later.url.url)).toHaveAttribute('data-count', '1')
    expect(screen.getByText(mockUrl.url)).toHaveAttribute('data-count', '0')
  })

  it('explains an empty list of links from followed people and keeps the scope on later pages', () => {
    mockUsePaginatedList.mockReturnValue({
      pages: [EMPTY_DATA],
      hasNextPage: false,
      endCursor: null,
      loadMore: vi.fn<() => void>(),
      fetchError: null,
      clearError: vi.fn<() => void>(),
    })
    render(
      <WebSearchListClient
        initialData={EMPTY_DATA}
        query=''
        scope='following'
      />,
    )
    expect(screen.getByText(/people you follow/iu)).toBeInTheDocument()
    expect(mockUsePaginatedList).toHaveBeenCalledWith(EMPTY_DATA, '/api/v1/web-search', {
      scope: 'following',
    })
  })
})
