import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
const mockRefresh = vi.fn<() => void>()
const {
  mockDeletePost,
  mockResolveModerationReport,
  mockRerunReportJudgement,
  mockOnError,
  mockOnSuccess,
} = vi.hoisted(() => ({
  mockDeletePost: vi.fn<VitestLooseMock>(),
  mockResolveModerationReport: vi.fn<VitestLooseMock>(),
  mockRerunReportJudgement: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  deletePost: mockDeletePost,
}))

vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveModerationReport: mockResolveModerationReport,
  rerunReportJudgement: mockRerunReportJudgement,
  getReportJudgementRun: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: mockOnSuccess }))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: mockRefresh }),
    }) as unknown as typeof import('next/navigation'),
)

import { ReportsClient } from '../reports-client'
import {
  makeCluster,
  makeClusteredReportsResponse,
} from '@/test-helpers/components/reports-client-clustered-fixtures'

describe('ReportsClient clustered staff reports', () => {
  afterEach(() => vi.clearAllMocks())

  it('renders report clusters with reason breakdown and indicators', () => {
    renderStaffReports()

    expect(screen.getByText('Reported post')).toBeVisible()
    expect(screen.getAllByText('2 reports').length).toBeGreaterThan(0)
    expect(screen.getByText('spam 2')).toBeVisible()
    expect(screen.getAllByText('Content duplicate').length).toBeGreaterThan(0)
    expect(screen.getByText('Vote spike')).toBeVisible()
    expect(screen.getByText('Copied post')).toBeVisible()
    expect(
      screen.queryByText('Reporter and reason summaries reflect a sample of 2 reports'),
    ).not.toBeInTheDocument()
  })

  it.each([
    { count: 1000, label: '1K+' },
    { count: 1500, label: '1.5K+' },
    { count: 1999, label: '1.9K+' },
  ])('marks capped count $count and sampled summaries', ({ count, label }) => {
    window.history.pushState({}, '', '/reports')
    const cluster = makeCluster({
      report_count: count,
      report_count_capped: true,
      summary_capped: true,
      reporter_count: count,
      reason_breakdown: [{ reason: 'spam', count }],
    })
    expect(cluster.summary_capped).toBe(true)
    const response = makeClusteredReportsResponse({
      duplicatePostIds: ['post-1', 'post-2', 'post-3'],
    })
    renderStaffReports({
      ...response,
      results: [cluster],
      duplicate_clusters: response.duplicate_clusters.map(duplicate => ({
        ...duplicate,
        report_count: count,
        report_count_capped: true,
        summary_capped: true,
        reason_breakdown: [{ reason: 'spam', count }],
        clusters: duplicate.clusters.map((duplicateCluster, index) => ({
          ...duplicateCluster,
          report_count_capped: index === 0,
          summary_capped: index === 0,
        })),
      })),
    })

    expect(screen.getByText(`${label} reports`)).toBeVisible()
    expect(screen.getByText(/Reporter and reason summaries reflect a sample of/)).toBeVisible()
    expect(screen.getByText(/Reason summaries reflect a sample of/)).toBeVisible()
  })

  it('badges clusters about a community moderator and offers the filter', () => {
    window.history.pushState({}, '', '/reports')
    const response = makeClusteredReportsResponse()
    renderStaffReports({
      ...response,
      results: [makeCluster({ about_community_moderator: true })],
      duplicate_clusters: [],
    })

    expect(screen.getByText('About community moderator')).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'Only reports about community moderators' }),
    ).toHaveAttribute('href', '/reports?cluster=entity&about_community_moderator=true')
  })

  it('removes every post in a duplicate cluster once', async () => {
    mockDeletePost.mockResolvedValue(undefined)
    renderStaffReports(
      makeClusteredReportsResponse({ duplicatePostIds: ['post-1', 'post-2', 'post-3'] }),
    )

    fireEvent.click(screen.getByRole('button', { name: /remove all/i }))
    fireEvent.click(screen.getByRole('button', { name: /remove posts/i }))

    await waitFor(() => expect(mockDeletePost).toHaveBeenCalledTimes(3))
    expect(mockDeletePost).toHaveBeenCalledWith('post-1')
    expect(mockDeletePost).toHaveBeenCalledWith('post-2')
    expect(mockDeletePost).toHaveBeenCalledWith('post-3')
    await waitFor(() => expect(screen.queryByText('Reported post')).not.toBeInTheDocument())
  })

  it('reviews loaded reports and keeps partial clusters visible until refresh', async () => {
    mockResolveModerationReport.mockResolvedValue(undefined)
    renderStaffReports({
      ...makeClusteredReportsResponse(),
      results: [makeCluster({ report_count: 3 })],
    })

    fireEvent.click(screen.getByRole('button', { name: /review loaded/i }))
    fireEvent.click(screen.getByRole('button', { name: /review loaded/i }))

    await waitFor(() => expect(mockResolveModerationReport).toHaveBeenCalledTimes(2))
    expect(mockResolveModerationReport).toHaveBeenCalledWith('report-post-1', 'reviewed')
    expect(mockRefresh).toHaveBeenCalled()
    expect(screen.getByText('Reported post')).toBeInTheDocument()
  })

  it('refreshes after partial cluster resolution failure', async () => {
    mockResolveModerationReport
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('already resolved'))
    renderStaffReports()

    fireEvent.click(screen.getAllByRole('button', { name: /review all/i })[0]!)
    fireEvent.click(screen.getByRole('button', { name: /review all/i }))

    await waitFor(() => expect(mockResolveModerationReport).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(mockOnError).toHaveBeenCalled())
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('hides duplicate cards when local removals drop below the duplicate threshold', async () => {
    mockResolveModerationReport.mockResolvedValue(undefined)
    renderStaffReports(
      makeClusteredReportsResponse({ duplicatePostIds: ['post-1', 'post-2', 'post-3'] }),
    )

    expect(screen.getByRole('button', { name: /remove all/i })).toBeVisible()

    fireEvent.click(screen.getAllByRole('button', { name: /review all/i })[0]!)
    fireEvent.click(screen.getByRole('button', { name: /review all/i }))

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /remove all/i })).not.toBeInTheDocument(),
    )
  })

  it('shows a fresh cluster wave after previous local removal', async () => {
    mockResolveModerationReport.mockResolvedValue(undefined)
    const { rerender } = renderStaffReports()

    // The resolve handler runs in an async React transition. Once the cluster is removed the card
    // (and its loading/disabled state) is gone, so nothing visible marks the action as settled.
    // Await `act` so the transition finishes before the next wave arrives; a synchronous
    // `rerender` that races a pending transition suspends inside `act` and is never rendered.
    fireEvent.click(screen.getAllByRole('button', { name: /review all/i })[0]!)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /review all/i }))
    })

    expect(screen.queryByText('Reported post')).not.toBeInTheDocument()
    rerender(
      <ReportsClient
        viewerTier='staff'
        data={{
          ...makeClusteredReportsResponse(),
          results: [makeCluster({ last_reported_at: '2026-06-01T00:00:00.000Z' })],
        }}
      />,
    )
    expect(screen.getByText('Reported post')).toBeInTheDocument()
  })

  it('removes comment targets from a cluster', async () => {
    mockDeletePost.mockResolvedValue(undefined)
    renderStaffReports({
      ...makeClusteredReportsResponse({ duplicatePostIds: [] }),
      results: [
        makeCluster({
          entity_type: 'comment',
          entity_id: 'comment-1',
          id: 'comment:comment-1',
        }),
      ],
    })

    fireEvent.click(screen.getByRole('button', { name: /remove target/i }))

    await waitFor(() => expect(mockDeletePost).toHaveBeenCalledWith('comment-1'))
    await waitFor(() => expect(screen.queryByText('Reported post')).not.toBeInTheDocument())
  })

  it('refreshes after partial duplicate removal failure', async () => {
    mockDeletePost
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('gone'))
      .mockResolvedValueOnce(undefined)
    renderStaffReports(
      makeClusteredReportsResponse({ duplicatePostIds: ['post-1', 'post-2', 'post-3'] }),
    )

    fireEvent.click(screen.getByRole('button', { name: /remove all/i }))
    fireEvent.click(screen.getByRole('button', { name: /remove posts/i }))

    await waitFor(() => expect(mockDeletePost).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(mockOnError).toHaveBeenCalled())
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('reruns judgement and renders next-page links with filters', async () => {
    mockRerunReportJudgement.mockResolvedValue({
      queued: true,
      rerun_by_id: 'admin-1',
      run_id: 'report_judgement_test-run',
    })
    renderStaffReports(
      {
        ...makeClusteredReportsResponse(),
        page_info: {
          has_next_page: true,
          has_previous_page: false,
          start_cursor: 'start-1',
          end_cursor: 'cursor-1',
        },
      },
      { statusFilter: 'pending', sortOrder: 'created_at_asc' },
    )

    fireEvent.click(screen.getAllByRole('button', { name: /re-run judgement/i })[0]!)

    await waitFor(() => expect(mockRerunReportJudgement).toHaveBeenCalled())
    expect(screen.getByRole('link', { name: /next page/i })).toHaveAttribute(
      'href',
      '/reports?status=pending&sort=created_at_asc&cluster=entity&after=cursor-1',
    )
  })

  it('hides duplicate removal outside the pending report filter', () => {
    renderStaffReports(makeClusteredReportsResponse(), { statusFilter: 'reviewed' })

    expect(screen.queryByRole('button', { name: /remove all/i })).not.toBeInTheDocument()
  })

  it('disables duplicate removal while a cluster judgement rerun is pending', async () => {
    mockRerunReportJudgement.mockResolvedValue({
      queued: true,
      rerun_by_id: 'admin-1',
      run_id: 'report_judgement_test-run',
    })
    renderStaffReports(
      makeClusteredReportsResponse({ duplicatePostIds: ['post-1', 'post-2', 'post-3'] }),
    )

    fireEvent.click(screen.getAllByRole('button', { name: /re-run judgement/i })[0]!)

    await waitFor(() => expect(mockRerunReportJudgement).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByRole('button', { name: /remove all/i })).toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: /remove all/i }))
    expect(screen.queryByRole('button', { name: /remove posts/i })).not.toBeInTheDocument()
    expect(mockDeletePost).not.toHaveBeenCalled()
  })
})

function renderStaffReports(
  data = makeClusteredReportsResponse(),
  options: Pick<ComponentProps<typeof ReportsClient>, 'statusFilter' | 'sortOrder'> = {},
) {
  return render(
    <ReportsClient
      viewerTier='staff'
      data={data}
      {...options}
    />,
  )
}
