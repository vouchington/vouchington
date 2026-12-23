import '@/test-helpers/components/communities/sort-reports-select.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import type {
  CommunityModerationReport,
  CommunityModerationReportsResponseBody,
  CommunityPostsResponseBody,
} from '@/types/api-responses'

const mockNav = createNavMock()

const {
  mockRejectPost,
  mockResolveCommunityModerationReport,
  mockUnpublishCommunityPost,
  mockDeletePost,
  mockToastSuccess,
  mockOnError,
  mockUsePaginatedList,
  mockGetExposureState,
} = vi.hoisted(() => ({
  mockRejectPost: vi.fn<VitestLooseMock>(),
  mockResolveCommunityModerationReport: vi.fn<VitestLooseMock>(),
  mockUnpublishCommunityPost: vi.fn<VitestLooseMock>(),
  mockDeletePost: vi.fn<VitestLooseMock>(),
  mockToastSuccess: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockUsePaginatedList: vi.fn<VitestLooseMock>(),
  mockGetExposureState: vi.fn<VitestLooseMock>(),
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
  rejectPost: mockRejectPost,
  unpublishCommunityPost: mockUnpublishCommunityPost,
}))
vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  deletePost: mockDeletePost,
}))
vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: mockToastSuccess,
}))
vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveCommunityModerationReport: mockResolveCommunityModerationReport,
}))
vi.mock(import('@/lib/api/client/moderation-exposure'), () => ({
  getExposureState: mockGetExposureState,
  recordMediaReveal: vi.fn<VitestLooseMock>(),
}))

import { ModQueue } from './mod-queue'

describe('ModQueue report actions', () => {
  beforeEach(() => {
    mockNav.reset()
    mockGetExposureState.mockResolvedValue({
      exposure: {
        count: 0,
        count_capped: false,
        threshold: 10,
        in_cooldown: false,
        cooldown_ends_at: null,
      },
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('confirms with a toast after dismissing a report', async () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    mockResolveCommunityModerationReport.mockResolvedValueOnce(undefined)

    render(
      <ModQueue
        data={makePostsResponse()}
        reportsData={makeReportsResponse()}
        communitySlug='credit-cards'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))

    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledWith('Report dismissed'))
    expect(mockResolveCommunityModerationReport).toHaveBeenCalledWith(
      'credit-cards',
      'report-1',
      'dismissed',
    )
  })

  it('removes a reported post after confirmation and closes the report', async () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    mockUnpublishCommunityPost.mockResolvedValueOnce(undefined)
    mockResolveCommunityModerationReport.mockResolvedValueOnce(undefined)

    render(
      <ModQueue
        data={makePostsResponse()}
        reportsData={makeReportsResponse()}
        communitySlug='credit-cards'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove', hidden: false }))

    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledWith('Content removed'))
    expect(mockUnpublishCommunityPost).toHaveBeenCalledWith('credit-cards', 'post-1')
    expect(mockResolveCommunityModerationReport).toHaveBeenCalledWith(
      'credit-cards',
      'report-1',
      'reviewed',
    )
  })

  it('sends a staff reason code when staff remove a pending-review post', async () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    mockRejectPost.mockResolvedValueOnce(undefined)
    mockResolveCommunityModerationReport.mockResolvedValueOnce(undefined)

    render(
      <ModQueue
        data={makePostsResponse()}
        reportsData={makeReportsResponse({
          reports: [makeReport({ target_pending_community_review: true })],
        })}
        communitySlug='credit-cards'
        isStaff
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove', hidden: false }))

    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledWith('Content removed'))
    expect(mockRejectPost).toHaveBeenCalledWith('credit-cards', 'post-1', {
      isStaff: true,
      text: '',
    })
  })

  it('sends no reason code when a moderator removes a pending-review post', async () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    mockRejectPost.mockResolvedValueOnce(undefined)
    mockResolveCommunityModerationReport.mockResolvedValueOnce(undefined)

    render(
      <ModQueue
        data={makePostsResponse()}
        reportsData={makeReportsResponse({
          reports: [makeReport({ target_pending_community_review: true })],
        })}
        communitySlug='credit-cards'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove', hidden: false }))

    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalledWith('Content removed'))
    expect(mockRejectPost).toHaveBeenCalledWith('credit-cards', 'post-1', {
      isStaff: false,
      text: '',
    })
  })

  it('says the report is still open when removal works but closing the report fails', async () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    mockUnpublishCommunityPost.mockResolvedValueOnce(undefined)
    const failure = new Error('resolve failed')
    mockOnError.mockImplementationOnce(
      (_: unknown, options: { fallback: string }) => options.fallback,
    )
    mockResolveCommunityModerationReport.mockRejectedValueOnce(failure)

    render(
      <ModQueue
        data={makePostsResponse()}
        reportsData={makeReportsResponse()}
        communitySlug='credit-cards'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove', hidden: false }))

    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(failure, {
        fallback: 'Content removed. The report is still open.',
        display: 'inline',
      }),
    )
    expect(screen.getByText('Content removed. The report is still open.')).toBeVisible()
    expect(mockToastSuccess).not.toHaveBeenCalled()
    expect(screen.queryByText('resolve failed')).toBeNull()
  })

  it('deletes a reported comment and offers no remove for user reports', async () => {
    mockUsePaginatedList.mockReturnValue(makePaginatedListState(makePostsResponse()))
    mockDeletePost.mockResolvedValueOnce(undefined)

    const { rerender } = render(
      <ModQueue
        data={makePostsResponse()}
        reportsData={makeReportsResponse({
          reports: [makeReport({ entity_type: 'comment', entity_id: 'comment-1' })],
        })}
        communitySlug='credit-cards'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Remove', hidden: false }))

    await waitFor(() => expect(mockDeletePost).toHaveBeenCalledWith('comment-1'))
    expect(mockResolveCommunityModerationReport).not.toHaveBeenCalled()

    rerender(
      <ModQueue
        data={makePostsResponse()}
        reportsData={makeReportsResponse({
          reports: [makeReport({ id: 'report-2', entity_type: 'user', entity_id: 'user-1' })],
        })}
        communitySlug='credit-cards'
      />,
    )
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  })
})

function makePostsResponse(): CommunityPostsResponseBody {
  return {
    results: [],
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    posts: {},
    posts_metrics: {},
  }
}

function makePaginatedListState(data: CommunityPostsResponseBody) {
  return {
    pages: [data],
    hasNextPage: false,
    endCursor: null,
    loadMore: vi.fn<() => void>(),
    fetchError: null,
    clearError: vi.fn<() => void>(),
  }
}

function makeReportsResponse(
  options: { reports?: CommunityModerationReport[] } = {},
): CommunityModerationReportsResponseBody {
  return { reports: options.reports ?? [makeReport()] }
}

function makeReport(overrides: Partial<CommunityModerationReport> = {}): CommunityModerationReport {
  return {
    id: 'report-1',
    created_at: '2026-05-31T00:00:00.000Z',
    reviewed_at: null,
    entity_type: 'post',
    entity_id: 'post-1',
    admin_action_path: null,
    target_label: 'Reported post',
    target_path: null,
    target_content: null,
    reason: 'spam',
    note: null,
    status: 'pending',
    report_count: 1,
    resolved_by_id: null,
    ...overrides,
  }
}
