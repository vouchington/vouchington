import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type { CommunityPostsResponseBody } from '@/types/api-responses'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'

const mockNav = createNavMock()

const { mockUsePaginatedList } = vi.hoisted(() => ({
  mockUsePaginatedList: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/hooks/use-paginated-list'), () => ({
  usePaginatedList: mockUsePaginatedList,
}))

vi.mock(import('@/lib/api/client'), () => ({
  approvePost: vi.fn<VitestLooseMock>(),
  rejectPost: vi.fn<VitestLooseMock>(),
  unpublishCommunityPost: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveCommunityModerationReport: vi.fn<VitestLooseMock>(),
}))

import { useModQueueData } from '../use-mod-queue-data'
import { ModQueue } from '../mod-queue'

const emptyPosts = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  posts: {},
  posts_metrics: {},
} as CommunityPostsResponseBody

describe('ModQueue continuation', () => {
  const observer = setupInfiniteScrollObserverHarness()

  afterEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('resolves reports loaded while removal is in flight, preserving proof and later reports', () => {
    const reports = [{ id: 'first', entity_id: 'post', reason: 'spam' }]
    mockUsePaginatedList.mockImplementation((_page, endpoint) => ({
      pages: endpoint.endsWith('/reports/pending') ? [{ reports }] : [emptyPosts],
    }))
    const { result, rerender } = renderHook(() =>
      useModQueueData({
        communitySlug: 'cards',
        data: emptyPosts,
        isStaff: true,
        reportSort: 'created_at_desc',
      }),
    )
    const started = result.current.dispatch
    reports.push(
      { id: 'second', entity_id: 'post', reason: 'spam' },
      { id: 'proof', entity_id: 'post', reason: 'proof' },
    )
    rerender()
    act(() => started({ type: 'content-removed', id: 'post' }))
    reports.push({ id: 'later', entity_id: 'post', reason: 'spam' })
    rerender()
    expect(result.current.reports.map(report => report.id)).toEqual(['proof', 'later'])
  })

  it('loads the next page when the current pending-post page is empty', () => {
    const loadMore = vi.fn<() => Promise<void>>(async () => {})
    mockUsePaginatedList.mockReturnValue({
      pages: [emptyPosts],
      hasNextPage: true,
      endCursor: 'cursor-1',
      loadMore,
      loadingMore: false,
      fetchError: null,
      clearError: vi.fn<() => void>(),
      resetKey: 0,
    })

    render(
      <ModQueue
        data={emptyPosts}
        communitySlug='credit-cards'
        activeTab='posts'
        activeTabIsExplicit
      />,
    )

    expect(screen.queryByText('No pending posts.')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(loadMore).toHaveBeenCalledOnce()
  })

  it('continues an empty reports page without a scroll', async () => {
    const loadMoreReports = vi.fn<() => Promise<void>>(async () => {})
    mockUsePaginatedList.mockImplementation((_initialPage, endpoint) => ({
      pages: [],
      hasNextPage: endpoint.endsWith('/reports/pending'),
      endCursor: endpoint.endsWith('/reports/pending') ? 'report-cursor' : null,
      loadMore: loadMoreReports,
      loadingMore: false,
      fetchError: null,
      clearError: vi.fn<() => void>(),
      resetKey: 0,
    }))

    render(
      <ModQueue
        data={emptyPosts}
        communitySlug='credit-cards'
      />,
    )

    expect(screen.queryByText('No pending reports.')).not.toBeInTheDocument()
    await act(async () => {
      observer.flushRaf()
      observer.triggerIntersection(true)
    })
    expect(loadMoreReports).toHaveBeenCalledOnce()
  })
})
