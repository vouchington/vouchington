import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type {
  CommunityModerationReport,
  CommunityModerationReportsResponseBody,
  CommunityPostsResponseBody,
} from '@/types/api-responses'

const mockNav = createNavMock()

const { mockResolveCommunityModerationReport, mockUsePaginatedList } = vi.hoisted(() => ({
  mockResolveCommunityModerationReport: vi.fn<VitestLooseMock>(),
  mockUsePaginatedList: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/hooks/use-paginated-list'), () => ({
  usePaginatedList: mockUsePaginatedList,
}))
vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveCommunityModerationReport: mockResolveCommunityModerationReport,
}))

import { ModQueue } from '../mod-queue'

const emptyPosts: CommunityPostsResponseBody = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  posts: {},
  posts_metrics: {},
}

const reportsData: CommunityModerationReportsResponseBody = {
  reports: [
    {
      id: 'report-1',
      created_at: '2026-05-31T00:00:00.000Z',
      reviewed_at: null,
      entity_type: 'post',
      entity_id: 'post-1',
      admin_action_path: '/discussion/reported-post',
      target_label: 'Reported post',
      target_path: '/discussion/reported-post',
      target_content: null,
      target_pending_community_review: false,
      reason: 'spam',
      note: null,
      status: 'pending',
      report_count: 1,
      resolved_by_id: null,
    } satisfies CommunityModerationReport,
  ],
}

describe('ModQueue bulk result', () => {
  afterEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('announces the result after a bulk action empties the queue', async () => {
    mockUsePaginatedList.mockReturnValue(paginatedState())
    mockResolveCommunityModerationReport.mockResolvedValueOnce(undefined)
    render(
      <ModQueue
        data={emptyPosts}
        reportsData={reportsData}
        communitySlug='credit-cards'
      />,
    )
    const status = screen.getByRole('status')

    fireEvent.click(screen.getByRole('checkbox', { name: /select report for reported post/i }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Dismiss' }))
    fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Confirm' }))

    await waitFor(() => expect(status).toHaveTextContent('1 succeeded'))
    expect(screen.getByRole('status')).toBe(status)
    expect(screen.getByText('No posts or reports pending review.')).toBeVisible()
  })

  it('empties the result while a retry runs, so the same counts are announced again', async () => {
    mockUsePaginatedList.mockReturnValue(paginatedState())
    mockResolveCommunityModerationReport.mockRejectedValueOnce(new Error('down'))
    render(
      <ModQueue
        data={emptyPosts}
        reportsData={reportsData}
        communitySlug='credit-cards'
      />,
    )
    const status = screen.getByRole('status')
    const dismiss = () => {
      fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Dismiss' }))
      fireEvent.click(within(getBulkToolbar()).getByRole('button', { name: 'Confirm' }))
    }

    fireEvent.click(screen.getByRole('checkbox', { name: /select report for reported post/i }))
    dismiss()
    await waitFor(() => expect(status).toHaveTextContent('0 succeeded, 1 failed'))

    const retry = Promise.withResolvers<void>()
    mockResolveCommunityModerationReport.mockReturnValueOnce(retry.promise)
    dismiss()

    expect(status).toBeEmptyDOMElement()
    retry.reject(new Error('down'))
    await waitFor(() => expect(status).toHaveTextContent('0 succeeded, 1 failed'))
  })
})

function paginatedState() {
  return {
    pages: [emptyPosts],
    hasNextPage: false,
    endCursor: null,
    loadMore: vi.fn<() => void>(),
    fetchError: null,
    clearError: vi.fn<() => void>(),
  }
}

function getBulkToolbar(): HTMLElement {
  return screen.getByText(/\d+ item(?:s)? selected/).parentElement!.parentElement!
}
