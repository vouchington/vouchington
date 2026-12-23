import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

const { mockGetReviewDisputes, mockGetCurrentUser, mockHeaders } = vi.hoisted(() => ({
  mockGetReviewDisputes: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockHeaders: vi.fn<VitestLooseMock>().mockResolvedValue({ get: () => null }),
}))

vi.mock(import('@/lib/api/server/disputes'), () => ({
  getReviewDisputes: mockGetReviewDisputes,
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

vi.mock(import('@/components/disputes/disputes-client'), () => ({
  DisputesClient: () => <div data-pw='disputes-client' />,
}))

import ReviewDisputesPage from './page'

const baseResponse = {
  disputes: [],
  page_info: { has_next_page: false as const, end_cursor: null },
}

describe('ReviewDisputesPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    [null, '/login?next=%2Fdisputes%3Fcursor%3Dabc123%26status%3Dpending'],
    [{ roles: [] }, '/my/disputes'],
  ] as const)('redirects %j to %s before loading the staff queue', async (user, target) => {
    mockGetCurrentUser.mockResolvedValue(user)
    if (!user)
      mockHeaders.mockResolvedValueOnce(
        new Headers({ 'x-pathname': '/disputes', 'x-search': 'cursor=abc123&status=pending' }),
      )
    await expect(
      ReviewDisputesPage({
        searchParams: Promise.resolve({ cursor: 'abc123', status: 'pending' }),
      }),
    ).rejects.toMatchObject({
      digest: expect.stringContaining(`;${target};`),
    })
    expect(mockGetReviewDisputes).not.toHaveBeenCalled()
  })

  registerAppealsDisputesPageCases({
    Page: ReviewDisputesPage,
    title: 'Review Disputes',
    staffCopy: 'Review disputes filed by verified topic representatives.',
    getCurrentUser: mockGetCurrentUser,
    fetchList: mockGetReviewDisputes,
    baseResponse,
    fetchSearchParams: { cursor: 'abc123', status: 'pending' },
    expectedFetchArgs: {
      searchParams: { limit: 50, cursor: 'abc123', status: 'pending' },
    },
    clientSelector: '[data-pw="disputes-client"]',
    fetchCaseName: 'fetches disputes with cursor when provided',
    clientCaseName: 'renders the disputes client component',
  })
})

describe('read ordering', () => {
  it('starts the dispute queue read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue({ roles: ['administrator'] })
    await renderWhileTranslationsPend(mockGetReviewDisputes, () =>
      ReviewDisputesPage({ searchParams: Promise.resolve({}) }),
    )

    expect(mockGetReviewDisputes).toHaveBeenCalled()
  })
})
