import { makeReport, makeReportsResponse } from '@/test-helpers/admin-reports'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'

const mockNav = createNavMock()

const { mockResolveModerationReport } = vi.hoisted(() => ({
  mockResolveModerationReport: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/reports'), () => ({
  resolveModerationReport: mockResolveModerationReport,
  rerunReportJudgement: vi.fn<VitestLooseMock>(),
  getReportJudgementRun: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

import { ReportsClient } from '../reports-client'

describe('ReportsClient bulk result', () => {
  afterEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('announces the result when every selected report succeeds, until the next selection', async () => {
    mockResolveModerationReport.mockResolvedValueOnce(undefined)
    const data = makeReportsResponse()
    render(
      <ReportsClient
        viewerTier='staff'
        data={{
          ...data,
          results: [...data.results, makeReport({ id: 'report-b', target_label: 'Second report' })],
        }}
      />,
    )
    const status = screen.getByRole('status')

    fireEvent.click(screen.getByRole('checkbox', { name: /select reported post report/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() => expect(status).toHaveTextContent('1 succeeded'))
    expect(screen.getByRole('status')).toBe(status)

    fireEvent.click(screen.getByRole('checkbox', { name: /select second report report/i }))

    expect(status).toBeEmptyDOMElement()
  })

  it('empties the result while a retry runs, so the same counts are announced again', async () => {
    mockResolveModerationReport.mockRejectedValueOnce(new Error('down'))
    render(
      <ReportsClient
        viewerTier='staff'
        data={makeReportsResponse()}
      />,
    )
    const status = screen.getByRole('status')
    const dismiss = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    }

    fireEvent.click(screen.getByRole('checkbox', { name: /select reported post report/i }))
    dismiss()
    await waitFor(() => expect(status).toHaveTextContent('0 succeeded, 1 failed'))

    const retry = Promise.withResolvers<void>()
    mockResolveModerationReport.mockReturnValueOnce(retry.promise)
    dismiss()

    expect(status).toBeEmptyDOMElement()
    retry.reject(new Error('down'))
    await waitFor(() => expect(status).toHaveTextContent('0 succeeded, 1 failed'))
  })
})
