import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { makeReport, makeReportsResponse } from '@/test-helpers/admin-reports'
import { ReportsClient } from './reports-client'
import { useFlatReportsState } from './use-flat-reports-state'

const mockResolveModerationReport = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveModerationReport: mockResolveModerationReport,
}))
vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

describe('Individual report counts', () => {
  it.each([
    ['pending', '1 report on this target in this view'],
    ['all', '2 reports on this target in this view'],
  ] as const)(
    'keeps the target count current after review in the %s queue',
    async (status, label) => {
      mockResolveModerationReport.mockResolvedValueOnce(undefined)
      const data = makeReportsResponse({ report_count: 2 })
      data.results.push(makeReport({ id: 'report-2', report_count: 2, reporter_user_id: 'user-2' }))
      render(
        <ReportsClient
          viewerTier='staff'
          statusFilter={status}
          data={data}
        />,
      )

      expect(screen.getAllByText('2 reports on this target in this view')).toHaveLength(2)
      fireEvent.click(
        screen.getAllByRole('button', { name: /mark reported post report reviewed/i })[0]!,
      )
      await waitFor(() => expect(screen.getAllByText('Reported post')).toHaveLength(1))
      expect(screen.getByText(label)).toBeVisible()
    },
  )

  it.each(['handleWarn', 'handleBanEvasionAction'] as const)(
    'updates only the pending target after %s and respects refreshed totals',
    action => {
      const data = makeReportsResponse({ report_count: 4 })
      const other = makeReport({ id: 'other', entity_id: 'post-2' })
      data.results.push(makeReport({ id: 'second', report_count: 4 }), other)
      const { result, rerender } = renderHook(
        response =>
          useFlatReportsState({ viewerTier: 'staff', data: response, canBulkRemove: false }),
        { initialProps: data },
      )
      act(() => result.current[action]('report-1'))
      expect(result.current.reports).toMatchObject([{ id: 'second', report_count: 3 }, other])
      rerender(makeReportsResponse({ id: 'second', report_count: 3 }))
      expect(result.current.reports).toMatchObject([{ id: 'second', report_count: 3 }])
    },
  )
})
