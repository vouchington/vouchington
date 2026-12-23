import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createTranslator, type MessageKey } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MfaReauthDialogMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import issuedApiKey from '../../../../api-fixtures/v1/responses/native.my.api-keys.create.json'
import scopeCatalogFixture from '../../../../api-fixtures/v1/responses/shared.scopes.catalog.json'
import type { ApiKey } from '@/types/api-keys'
import type { ScopeCatalogResponse } from '@/types/scopes'
import { ApiKeysManager } from '../api-keys-manager'

let translate!: (key: MessageKey, params?: Record<string, unknown>) => string
vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => translate,
}))
vi.mock(
  import('@/components/my/mfa-reauth-dialog'),
  () =>
    ({
      MfaReauthDialog: MfaReauthDialogMock,
    }) as unknown as typeof import('@/components/my/mfa-reauth-dialog'),
)
vi.mock(
  import('@/lib/api/client'),
  () =>
    ({
      getMfaStatusClient: vi.fn<VitestLooseMock>().mockResolvedValue({ totp_count: 0 }),
    }) as unknown as typeof import('@/lib/api/client'),
)
vi.mock(import('@/lib/api/client/api-keys'), () => ({
  createApiKey: vi.fn<VitestLooseMock>(),
  getApiKeys: vi.fn<VitestLooseMock>(),
  rotateApiKey: vi.fn<VitestLooseMock>(),
  revokeApiKey: vi.fn<VitestLooseMock>(),
}))

import { createApiKey, getApiKeys, rotateApiKey } from '@/lib/api/client/api-keys'

const lastPage = { has_next_page: false, end_cursor: null, start_cursor: null }

function renderManager(results: ApiKey[] = []) {
  render(
    <ApiKeysManager
      scopeCatalog={scopeCatalogFixture as ScopeCatalogResponse}
      initialData={{ results, page_info: lastPage }}
    />,
  )
}

function dialog() {
  return screen.getByTestId('mfa-reauth-dialog')
}

async function submitNewKey(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: /Create API Key/i }))
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: label } })
  fireEvent.click(screen.getByRole('button', { name: /^Create$/ }))
  await waitFor(() => expect(dialog()).toHaveAttribute('data-open', 'true'))
}

describe('ApiKeysManager fresh authentication', () => {
  beforeAll(() => {
    translate = createTranslator('en', enMessages)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(createApiKey).mockResolvedValue(issuedApiKey)
    vi.mocked(rotateApiKey).mockResolvedValue(issuedApiKey)
    vi.mocked(getApiKeys).mockResolvedValue({ results: [], page_info: lastPage })
  })

  it('finishes the typed create once the member confirms', async () => {
    renderManager()
    await submitNewKey('Feed reader')
    expect(createApiKey).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Verify MFA' }))

    await waitFor(() =>
      expect(createApiKey).toHaveBeenCalledWith(
        'Feed reader',
        'rss',
        ['rss:read'],
        90,
        'reauth-token',
      ),
    )
  })

  it('keeps what was typed when the member cancels the confirmation', async () => {
    renderManager()
    await submitNewKey('Feed reader')

    fireEvent.click(screen.getByRole('button', { name: 'Close MFA' }))

    await waitFor(() => expect(dialog()).toHaveAttribute('data-open', 'false'))
    expect(screen.getByLabelText('Label')).toHaveValue('Feed reader')
    expect(createApiKey).not.toHaveBeenCalled()
  })

  it('rotates only after the member confirms', async () => {
    const key = { ...issuedApiKey.api_key, expires_at: null } as ApiKey
    renderManager([key])

    fireEvent.click(screen.getByRole('button', { name: 'Rotate' }))
    await waitFor(() => expect(dialog()).toHaveAttribute('data-open', 'true'))
    expect(rotateApiKey).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Verify MFA' }))

    await waitFor(() => expect(rotateApiKey).toHaveBeenCalledWith(key.id, 'reauth-token'))
  })
})
