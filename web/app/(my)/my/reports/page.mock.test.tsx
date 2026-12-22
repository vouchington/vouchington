import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

const { mockGetMemberPendingModerationReports, mockGetCurrentUser, mockReportsClient } = vi.hoisted(
  () => ({
    mockGetMemberPendingModerationReports: vi.fn<VitestLooseMock>(),
    mockGetCurrentUser: vi.fn<VitestLooseMock>(),
    mockReportsClient: vi.fn<VitestLooseMock>(),
  }),
)

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  usePathname: () => '/my/reports',
}))

vi.mock(import('@/lib/api/server'), () => ({
  getMemberPendingModerationReports: mockGetMemberPendingModerationReports,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav data-pw='breadcrumbs' />,
}))

vi.mock(import('@/components/admin/reports-client'), () => ({
  ReportsClient: (props: unknown) => {
    mockReportsClient(props)
    return <div data-pw='reports-client' />
  },
}))

import MyReportsPage from './page'

const baseResponse = {
  results: [],
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}

describe('MyReportsPage', () => {
  it('shows the member view, even to staff, and keeps links on /my/reports', async () => {
    mockGetCurrentUser.mockResolvedValue({ roles: ['administrator'] })
    mockGetMemberPendingModerationReports.mockResolvedValueOnce(baseResponse)

    render(
      await MyReportsPage({
        searchParams: Promise.resolve({ after: 'cursor-1', sort: 'created_at_asc' }),
      }),
    )

    expect(mockGetMemberPendingModerationReports).toHaveBeenCalledWith({
      searchParams: {
        after: 'cursor-1',
        limit: 50,
        mine: true,
        sort: 'created_at_asc',
        status: 'all',
      },
    })
    expect(screen.getByText('My reports')).toBeVisible()
    expect(screen.getByText('Reports you submitted and their status.')).toBeVisible()
    expect(mockReportsClient).toHaveBeenLastCalledWith(
      expect.objectContaining({ viewerTier: 'member', statusFilter: 'all' }),
    )
  })

  it('forwards explicit status filters to the reports API', async () => {
    mockGetCurrentUser.mockResolvedValue({ roles: [] })
    mockGetMemberPendingModerationReports.mockResolvedValueOnce(baseResponse)

    render(
      await MyReportsPage({
        searchParams: Promise.resolve({ status: 'reviewed' }),
      }),
    )

    expect(mockGetMemberPendingModerationReports).toHaveBeenCalledWith({
      searchParams: {
        limit: 50,
        mine: true,
        sort: 'created_at_desc',
        status: 'reviewed',
      },
    })
    expect(mockReportsClient).toHaveBeenLastCalledWith(
      expect.objectContaining({ viewerTier: 'member', statusFilter: 'reviewed' }),
    )
  })
})

describe('read ordering', () => {
  it('starts the report list read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    await renderWhileTranslationsPend(mockGetMemberPendingModerationReports, () =>
      MyReportsPage({ searchParams: Promise.resolve({}) }),
    )

    expect(mockGetMemberPendingModerationReports).toHaveBeenCalled()
  })
})
