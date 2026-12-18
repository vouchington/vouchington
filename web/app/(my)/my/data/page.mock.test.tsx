import { render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTranslator, type MessageKey } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import type { DataRequest } from '@/types/api-responses'

const { mockRequireCurrentUser, mockGetUserDataRequest } = vi.hoisted(() => ({
  mockRequireCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetUserDataRequest: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: mockRequireCurrentUser,
}))

vi.mock(import('@/lib/api/server/users'), () => ({
  getUserDataRequestServer: mockGetUserDataRequest,
}))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  usePathname: () => '/my/data',
}))

vi.mock(import('./data-request-section'), () => ({
  DataRequestSection: ({
    userId,
    initialRequest,
    initialLoadError,
  }: {
    userId: string
    initialRequest: DataRequest | null
    initialLoadError?: boolean
  }) => (
    <div
      data-pw='data-request-section'
      data-initial-request={JSON.stringify(initialRequest)}
      data-initial-load-error={String(Boolean(initialLoadError))}
    >
      {userId}
    </div>
  ),
}))

vi.mock(import('./delete-account-dialog'), () => ({
  DeleteAccountDialog: ({ userId }: { userId: string }) => (
    <button
      type='button'
      data-pw='delete-account-dialog'
    >
      {userId}
    </button>
  ),
}))

// DataPage calls getTranslations(), which resolves the request's UI locale via
// getResolvedUiLocale() (headers()/getCurrentUser() — no request context in this test). Mocking
// the boundary with a real-catalog translator keeps the render synchronous while still resolving
// keys against the real en catalog, so drift in ts-shared/ui-messages/messages/en.ts still breaks
// this test.
let translate!: (key: MessageKey, params?: Record<string, unknown>) => string

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: () => Promise.resolve(translate),
}))

import DataPage from './page'

describe('DataPage', () => {
  beforeAll(async () => {
    translate = createTranslator('en', enMessages)
  })

  beforeEach(() => {
    mockRequireCurrentUser.mockReset()
    mockGetUserDataRequest.mockReset()
  })

  it('loads the initial data export state server-side and renders user-scoped controls', async () => {
    mockRequireCurrentUser.mockResolvedValueOnce({ id: 'user-1', username: 'alice' })
    mockGetUserDataRequest.mockResolvedValueOnce(null)

    const { container } = render(await DataPage())

    expect(mockRequireCurrentUser).toHaveBeenCalled()
    expect(mockGetUserDataRequest).toHaveBeenCalledWith('user-1')
    expect(container.querySelector('[data-pw="settings-page-header-title"]')).toHaveTextContent(
      'Your Data',
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Your Data' })).toBeVisible()
    expect(screen.getByRole('heading', { level: 2, name: 'Delete Account' })).toBeVisible()
    const section = container.querySelector('[data-pw="data-request-section"]')
    expect(section).toHaveTextContent('user-1')
    expect(section).toHaveAttribute('data-initial-request', 'null')
    expect(section).toHaveAttribute('data-initial-load-error', 'false')
    expect(container.querySelector('[data-pw="delete-account-dialog"]')).toHaveTextContent('user-1')
    expect(screen.getByText('Delete Account')).toBeVisible()
  })

  it('passes an existing server-loaded export request to DataRequestSection', async () => {
    const existingRequest: DataRequest = {
      id: 'export-1',
      status: 'ready',
      created_at: '2026-07-01T16:00:00Z',
      expires_at: '2027-07-08T16:04:00Z',
      download_url: 'https://exports.example.test/user-2/export.zip',
    }
    mockRequireCurrentUser.mockResolvedValueOnce({ id: 'user-2', username: 'bob' })
    mockGetUserDataRequest.mockResolvedValueOnce(existingRequest)

    const { container } = render(await DataPage())

    const section = container.querySelector('[data-pw="data-request-section"]')
    expect(section).toHaveAttribute('data-initial-request', JSON.stringify(existingRequest))
    expect(section).toHaveAttribute('data-initial-load-error', 'false')
  })

  it('degrades to initialLoadError when loading the export status fails on the server', async () => {
    mockRequireCurrentUser.mockResolvedValueOnce({ id: 'user-3', username: 'carol' })
    mockGetUserDataRequest.mockRejectedValueOnce(new Error('backend unavailable'))

    const { container } = render(await DataPage())

    const section = container.querySelector('[data-pw="data-request-section"]')
    expect(section).toHaveAttribute('data-initial-request', 'null')
    expect(section).toHaveAttribute('data-initial-load-error', 'true')
    expect(container.querySelector('[data-pw="delete-account-dialog"]')).toHaveTextContent('user-3')
  })
})
