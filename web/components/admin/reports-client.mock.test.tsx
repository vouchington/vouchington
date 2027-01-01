import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'

const mockNav = createNavMock()
const {
  mockResolveModerationReport,
  mockRerunReportJudgement,
  mockGetReportJudgementRun,
  mockOnError,
  mockOnSuccess,
} = vi.hoisted(() => ({
  mockResolveModerationReport: vi.fn<VitestLooseMock>(),
  mockRerunReportJudgement: vi.fn<VitestLooseMock>(),
  mockGetReportJudgementRun: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveModerationReport: mockResolveModerationReport,
  rerunReportJudgement: mockRerunReportJudgement,
  getReportJudgementRun: mockGetReportJudgementRun,
}))

vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: mockOnSuccess }))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: (props: {
        children: ReactNode
        onValueChange: (value: string) => void
        value: string
      }) => (
        <select
          aria-label='Sort reports'
          value={props.value}
          onChange={event => props.onValueChange(event.currentTarget.value)}
        >
          {props.children}
        </select>
      ),
      SelectContent: ({ children }: { children: ReactNode }) => children,
      SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
      SelectTrigger: ({ children }: { children: ReactNode }) => children,
      SelectValue: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

import { ReportsClient } from './reports-client'
import { makeReportsResponse } from '@/test-helpers/admin-reports'

describe('ReportsClient', () => {
  beforeEach(() => {
    mockNav.reset()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('preserves status and sort on the individual reports link and hides it under the moderator filter', () => {
    const props = {
      viewerTier: 'staff',
      statusFilter: 'reviewed',
      sortOrder: 'created_at_asc',
      data: {
        cluster_mode: 'entity',
        results: [],
        duplicate_clusters: [],
        page_info: makeReportsResponse().page_info,
      },
    } satisfies React.ComponentProps<typeof ReportsClient>
    const { rerender } = render(<ReportsClient {...props} />)
    const link = { name: 'Show individual reports' }
    expect(screen.getByRole('link', link)).toHaveAttribute(
      'href',
      '/reports?status=reviewed&sort=created_at_asc&cluster=none',
    )

    rerender(
      <ReportsClient
        {...props}
        aboutCommunityModerator
      />,
    )
    expect(screen.queryByRole('link', link)).not.toBeInTheDocument()
  })

  it('removes a report after it is marked reviewed', async () => {
    mockResolveModerationReport.mockResolvedValueOnce(undefined)
    render(
      <ReportsClient
        viewerTier='staff'
        data={makeReportsResponse()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /mark reported post report reviewed/i }))

    await waitFor(() => expect(screen.queryByText('Reported post')).not.toBeInTheDocument())
    expect(mockResolveModerationReport).toHaveBeenCalledWith('report-1', 'reviewed')
  })

  it.each([
    [1, '1 report on this target in this view'],
    [2, '2 reports on this target in this view'],
  ] as const)('labels the target total for a count of %i', (count, label) => {
    const { container } = render(
      <ReportsClient
        viewerTier='staff'
        data={makeReportsResponse({ report_count: count })}
      />,
    )

    expect(container.querySelector('[data-pw="moderation-sla-badge"]')).not.toBeNull()
    expect(screen.getByText(label)).toBeVisible()
  })

  it.each([
    ['created_at_asc', 'created_at_asc'],
    ['created_at_desc', 'created_at_desc'],
    ['severity', 'created_at_desc'],
    ['most_reported', 'created_at_desc'],
  ] as const)('links from %s to the first grouped page with %s', (sortOrder, groupedSort) => {
    render(
      <ReportsClient
        viewerTier='staff'
        data={makeReportsResponse()}
        statusFilter='reviewed'
        sortOrder={sortOrder}
        currentAfter='flat-cursor'
        clusterMode='none'
      />,
    )

    expect(screen.getByRole('link', { name: 'Show grouped reports' })).toHaveAttribute(
      'href',
      `/reports?status=reviewed&sort=${groupedSort}&cluster=entity`,
    )
  })

  it('drops status=all from the grouped reports link', () => {
    render(
      <ReportsClient
        viewerTier='staff'
        data={makeReportsResponse()}
        statusFilter='all'
        sortOrder='created_at_asc'
        clusterMode='none'
      />,
    )

    expect(screen.getByRole('link', { name: 'Show grouped reports' })).toHaveAttribute(
      'href',
      '/reports?sort=created_at_asc&cluster=entity',
    )
  })

  it.each(['after', 'before'] as const)(
    'updates the URL sort and clears the %s cursor',
    cursorDirection => {
      window.history.pushState({}, '', `/reports?status=pending&${cursorDirection}=abc`)
      render(
        <ReportsClient
          viewerTier='staff'
          data={makeReportsResponse()}
          sortOrder='severity'
        />,
      )

      fireEvent.change(screen.getByLabelText('Sort reports'), {
        target: { value: 'most_reported' },
      })

      expect(mockNav.push).toHaveBeenCalledWith('/reports?status=pending&sort=most_reported', {
        scroll: false,
      })
    },
  )

  it('routes a failed dismissal through onError', async () => {
    const failure = new Error('Nope')
    mockResolveModerationReport.mockRejectedValueOnce(failure)
    render(
      <ReportsClient
        viewerTier='staff'
        data={makeReportsResponse()}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /dismiss reported post report/i }))

    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(
        failure,
        expect.objectContaining({ fallback: 'Failed to update report' }),
      ),
    )
    // The row remains (not resolved) since the mutation failed.
    expect(screen.getByText('Reported post')).toBeVisible()
  })

  describe('AdminReportRow resolve buttons', () => {
    it('shows Reviewed and Dismiss buttons for a pending report', () => {
      render(
        <ReportsClient
          viewerTier='staff'
          data={makeReportsResponse({ status: 'pending' })}
        />,
      )

      expect(
        screen.getByRole('button', { name: /mark reported post report reviewed/i }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('button', { name: /dismiss reported post report/i }),
      ).toBeInTheDocument()
    })

    it.each(['reviewed', 'dismissed'] as const)(
      'does NOT show Reviewed/Dismiss buttons for a %s report',
      status => {
        render(
          <ReportsClient
            viewerTier='staff'
            data={makeReportsResponse({ status })}
          />,
        )

        expect(
          screen.queryByRole('button', { name: /mark reported post report reviewed/i }),
        ).not.toBeInTheDocument()
        expect(
          screen.queryByRole('button', { name: /dismiss reported post report/i }),
        ).not.toBeInTheDocument()
        expect(screen.getByText('Reported post')).toBeInTheDocument()
      },
    )
  })

  describe('judgement verdict chip', () => {
    const testJudgement = {
      id: '00000000-0000-7000-8000-000000000001',
      recommended_action: 'remove' as const,
      public_response: 'This content was removed for violating our spam policy.',
      internal_response: 'Clear spam pattern detected across multiple communities.',
      is_stale: false,
      judged_report_count: 1,
      judged_report_count_capped: false,
      current_report_count: 1,
      current_report_count_capped: false,
    }

    it('renders a verdict chip when the report has a judgement', () => {
      render(
        <ReportsClient
          viewerTier='staff'
          data={makeReportsResponse({ judgement: testJudgement })}
        />,
      )

      expect(
        screen.getByRole('button', { name: 'View AI judgement details: Remove' }),
      ).toBeInTheDocument()
    })
  })
})
