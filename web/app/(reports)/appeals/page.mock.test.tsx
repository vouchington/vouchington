import { render, screen } from '@testing-library/react'
import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { describe, expect, it, vi } from 'vitest'
import { registerAppealsDisputesPageCases } from '@/test-helpers/app/reports/appeals-disputes-page-cases'

// Resolve the server section before mounting its client children in jsdom.
vi.mock(import('@/components/shared/stream-section'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    renderStreamedSection: <T,>(...args: Parameters<typeof actual.renderStreamedSection<T>>) =>
      actual.renderStreamedSection(false, args[1], args[2], args[3]),
  }
})

const { mockGetModerationAppeals, mockGetCurrentUser, mockHeaders } = vi.hoisted(() => ({
  mockGetModerationAppeals: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockHeaders: vi.fn<VitestLooseMock>().mockResolvedValue({ get: () => null }),
}))

vi.mock(import('@/lib/api/server/appeals'), () => ({
  getModerationAppeals: mockGetModerationAppeals,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('next/headers'), () => ({
  headers: mockHeaders,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav data-pw='breadcrumbs' />,
}))

vi.mock(import('@/components/appeals/appeals-client'), () => ({
  AppealsClient: () => <div data-pw='appeals-client' />,
}))

import ModerationAppealsPage from './page'

const baseResponse = {
  appeals: [],
  page_info: { has_next_page: false as const, end_cursor: null },
}

describe('ModerationAppealsPage', () => {
  it('renders the member description for a non-staff user', async () => {
    mockGetCurrentUser.mockResolvedValue({ roles: [] })
    mockGetModerationAppeals.mockResolvedValueOnce(baseResponse)
    render(await ModerationAppealsPage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByText('Appeals against moderation decisions on this platform.')).toBeVisible()
  })

  registerAppealsDisputesPageCases({
    Page: ModerationAppealsPage,
    title: 'Moderation Appeals',
    staffCopy: 'Review appeals filed by members against moderation decisions.',
    getCurrentUser: mockGetCurrentUser,
    fetchList: mockGetModerationAppeals,
    baseResponse,
    fetchSearchParams: { cursor: 'abc123', status: 'resolved' },
    expectedFetchArgs: {
      searchParams: { limit: 50, cursor: 'abc123', status: 'resolved' },
    },
    clientSelector: '[data-pw="appeals-client"]',
    fetchCaseName: 'fetches appeals with cursor and status when provided',
    clientCaseName: 'renders the appeals client component',
  })
})

describe('read ordering', () => {
  it('starts the appeals read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    await renderWhileTranslationsPend(mockGetModerationAppeals, () =>
      ModerationAppealsPage({ searchParams: Promise.resolve({}) }),
    )

    expect(mockGetModerationAppeals).toHaveBeenCalled()
  })
})
