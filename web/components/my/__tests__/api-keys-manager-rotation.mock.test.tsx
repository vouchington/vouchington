import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createTranslator, type MessageKey } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { ScopeCatalogResponse } from '@/types/scopes'
import issuedApiKey from '../../../../api-fixtures/v1/responses/native.my.api-keys.create.json'
import rotatedApiKey from '../../../../api-fixtures/v1/responses/native.my.api-keys.rotate.json'
import scopeCatalogFixture from '../../../../api-fixtures/v1/responses/shared.scopes.catalog.json'
import { ApiKeysManager } from '../api-keys-manager'

let translate!: (key: MessageKey, params?: Record<string, unknown>) => string
vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => translate,
}))
vi.mock(
  import('sonner'),
  () =>
    ({
      toast: {
        success: vi.fn<VitestLooseMock>(),
        error: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('sonner'),
)
vi.mock(import('../use-fresh-authentication'), async () => {
  const { useFreshAuthenticationMock } =
    await import('@/test-helpers/components/my/mfa-reauth-dialog.mock-support')
  return { useFreshAuthentication: useFreshAuthenticationMock }
})
vi.mock(import('@/lib/api/client/api-keys'), () => ({
  createApiKey: vi.fn<VitestLooseMock>(),
  getApiKeys: vi.fn<VitestLooseMock>(),
  rotateApiKey: vi.fn<VitestLooseMock>(),
  revokeApiKey: vi.fn<VitestLooseMock>(),
}))

import { getApiKeys, rotateApiKey } from '@/lib/api/client/api-keys'

const mockGet = vi.mocked(getApiKeys)
const scopeCatalog = scopeCatalogFixture as ScopeCatalogResponse
const lastPage = { has_next_page: false, end_cursor: null, start_cursor: null }

describe('ApiKeysManager rotation', () => {
  beforeAll(() => {
    translate = createTranslator('en', enMessages)
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps the raw key on refresh failure and clears the error after recovery', async () => {
    const old = { ...issuedApiKey.api_key, expires_at: null }
    const initialData = { results: [old], page_info: lastPage }
    const loadError = 'Failed to load API keys. Please refresh.'
    vi.mocked(rotateApiKey).mockResolvedValueOnce(rotatedApiKey)
    mockGet.mockRejectedValueOnce(new Error('List refresh failed'))
    render(<ApiKeysManager {...{ scopeCatalog, initialData }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }))
    await waitFor(() =>
      expect(screen.getByLabelText('New API key')).toHaveValue(rotatedApiKey.raw_key),
    )
    expect(await screen.findByText(loadError)).toBeVisible()
    expect(toast.error).not.toHaveBeenCalled()
    expect(screen.getByText('Replaced')).toBeVisible()
    expect(rotateApiKey).toHaveBeenCalledOnce()

    const second = { ...rotatedApiKey.api_key, id: 'second-replacement' }
    const refreshedOnly = { ...old, id: 'refreshed-only-key', label: 'Only after refresh' }
    vi.mocked(rotateApiKey).mockResolvedValueOnce({ api_key: second, raw_key: 'second-raw-key' })
    mockGet.mockResolvedValueOnce({ results: [refreshedOnly, second], page_info: lastPage })
    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }))
    expect(await screen.findByText('Only after refresh')).toBeVisible()
    expect(screen.queryByText(loadError)).not.toBeInTheDocument()
  })

  it('keeps a later-page key replaced when the refreshed first page omits it', async () => {
    const old = { ...issuedApiKey.api_key, expires_at: null }
    const rotated = { ...rotatedApiKey, api_key: { ...rotatedApiKey.api_key, expires_at: null } }
    const refreshedOnly = { ...old, id: 'refreshed-only-key', label: 'Only after refresh' }
    const refresh = Promise.withResolvers<Awaited<ReturnType<typeof getApiKeys>>>()
    mockGet
      .mockResolvedValueOnce({ results: [old], page_info: lastPage })
      .mockReturnValueOnce(refresh.promise)
    vi.mocked(rotateApiKey).mockResolvedValue(rotated)
    render(
      <ApiKeysManager
        scopeCatalog={scopeCatalog}
        initialData={{
          results: [],
          page_info: { has_next_page: true, end_cursor: 'later-page', start_cursor: null },
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Load more/i }))
    fireEvent.click(await screen.findByRole('button', { name: 'Rotate' }))
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('Only after refresh')).not.toBeInTheDocument()
    refresh.resolve({ results: [refreshedOnly, rotated.api_key], page_info: lastPage })
    expect(await screen.findByText('Only after refresh')).toBeVisible()
    expect(screen.getByText('Replaced')).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Rotate' })).toHaveLength(2)
  })
})
