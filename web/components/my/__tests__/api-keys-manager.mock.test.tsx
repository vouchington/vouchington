import { useFreshAuthenticationMock } from '@/test-helpers/components/my/mfa-reauth-dialog.mock-support'
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { createTranslator, type MessageKey } from '@ts-shared/ui-messages'
import { ApiKeysManager } from '../api-keys-manager'
import type { ApiKey } from '@/types/api-keys'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'

// ApiKeysManager (and its child components) call useTranslations(), which suspends via `use()`
// on the real dynamic import. Mocking the hook (rather than wrapping every render in <Suspense>)
// keeps this file's existing synchronous render()/fireEvent flow intact while still resolving
// keys against the real `en` catalog, so drift in ts-shared/ui-messages/messages/en.ts still
// breaks this test. See language-form.mock.test.tsx for the same pattern.
let translate!: (key: MessageKey, params?: Record<string, unknown>) => string

vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => translate,
}))

// Mock toast notification library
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

// Mock client API calls
vi.mock(import('../use-fresh-authentication'), () => ({
  useFreshAuthentication: useFreshAuthenticationMock,
}))

vi.mock(import('@/lib/api/client/api-keys'), () => ({
  createApiKey: vi.fn<VitestLooseMock>(),
  getApiKeys: vi.fn<VitestLooseMock>(),
  rotateApiKey: vi.fn<VitestLooseMock>(),
  revokeApiKey: vi.fn<VitestLooseMock>(),
}))

import { createApiKey, getApiKeys, revokeApiKey } from '@/lib/api/client/api-keys'
import { toast } from 'sonner'

const mockCreate = vi.mocked(createApiKey)
const mockGet = vi.mocked(getApiKeys)
const mockRevoke = vi.mocked(revokeApiKey)
const mockToastSuccess = vi.mocked(toast.success)
const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

const initialApiKeys: ApiKey[] = [
  {
    id: 'key-1',
    label: 'FeedReader',
    prefix: 'rss_live_123',
    type: 'rss',
    permissions: ['rss:read'],
    created_at: '2023-01-01T00:00:00Z',
    updated_at: '2023-01-01T00:00:00Z',
    last_used_at: null,
    revoked_at: null,
    expires_at: null,
    replaced_by_api_key_id: null,
    expiry_reminder_sent_at: null,
  },
  {
    id: 'key-2',
    label: 'OldReader',
    prefix: 'rss_live_456',
    type: 'rss',
    permissions: ['rss:read'],
    created_at: '2022-01-01T00:00:00Z',
    updated_at: '2022-01-01T00:00:00Z',
    last_used_at: '2022-06-01T00:00:00Z',
    revoked_at: '2022-12-31T00:00:00Z',
    expires_at: null,
    replaced_by_api_key_id: null,
    expiry_reminder_sent_at: null,
  },
]

function findCreateApiKeyButton() {
  return screen.findByRole('button', { name: /Create API Key/i })
}

const managerProps = {
  scopeCatalog: { scopes: [], audiences: [] },
  initialData: {
    results: initialApiKeys,
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  },
}
describe('ApiKeysManager Integration Flow', () => {
  beforeAll(async () => {
    translate = createTranslator('en', enMessages)
  })

  beforeEach(() => {
    vi.clearAllMocks()

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn<VitestLooseMock>().mockResolvedValue(undefined) },
    })

    mockCreate.mockResolvedValue({
      raw_key: 'voucha_rss_789_full_secret_value',
      api_key: {
        id: 'key-3',
        label: 'New RSS Reader',
        prefix: 'rss_live_789',
        type: 'rss',
        permissions: ['rss:read'],
        created_at: '2026-05-22T04:00:00Z',
        updated_at: '2026-05-22T04:00:00Z',
        last_used_at: null,
        revoked_at: null,
        expires_at: null,
        replaced_by_api_key_id: null,
        expiry_reminder_sent_at: null,
      },
    })

    mockRevoke.mockResolvedValue(undefined)
  })

  afterEach(() => {
    restoreNavigatorClipboard()
  })

  it('displays the server page without a mount request', () => {
    render(<ApiKeysManager {...managerProps} />)

    expect(mockGet).not.toHaveBeenCalled()
    expect(screen.getByText('FeedReader')).toBeInTheDocument()
    expect(screen.getByText('rss_live_123...')).toBeInTheDocument()
    expect(screen.getByText('Revoked Keys')).toBeInTheDocument()
    expect(screen.getByText('OldReader')).toBeInTheDocument()
  })

  it('toggles creation form, validates input, and cancels', async () => {
    render(<ApiKeysManager {...managerProps} />)

    const createButton = await findCreateApiKeyButton()
    fireEvent.click(createButton)

    expect(screen.getByLabelText('Label')).toHaveAttribute('maxlength', '100')
    expect(screen.getByText('Create API key')).toBeInTheDocument()

    const submitButton = screen.getByRole('button', { name: /^Create$/ })
    expect(submitButton).toBeDisabled()

    const cancelButton = screen.getByRole('button', { name: /Cancel/i })
    fireEvent.click(cancelButton)
    expect(screen.queryByText('Create API key')).not.toBeInTheDocument()
  })

  it('locks the creation form while the key is being created', async () => {
    const create = Promise.withResolvers<never>()
    mockCreate.mockReturnValueOnce(create.promise)
    render(<ApiKeysManager {...managerProps} />)
    fireEvent.click(await findCreateApiKeyButton())
    const label = screen.getByLabelText('Label')
    fireEvent.change(label, { target: { value: 'New RSS Reader' } })
    fireEvent.click(screen.getByRole('button', { name: /^Create$/ }))

    await waitFor(() => expect(label).toBeDisabled())
    expect(screen.getAllByRole('radio')[0]).toBeDisabled()
    expect(screen.getByRole('button', { name: /Cancel/i })).toBeDisabled()
    create.reject(new Error('Create failed'))
    await waitFor(() => expect(label).toBeEnabled())
    expect(label).toHaveValue('New RSS Reader')
  })

  it('successfully creates an API key and allows copying the raw key', async () => {
    render(<ApiKeysManager {...managerProps} />)

    fireEvent.click(await findCreateApiKeyButton())

    const labelInput = screen.getByLabelText('Label')
    fireEvent.change(labelInput, { target: { value: 'New RSS Reader' } })

    const submitButton = screen.getByRole('button', { name: /^Create$/ })
    await act(async () => {
      fireEvent.click(submitButton)
    })

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith(
        'New RSS Reader',
        'rss',
        ['rss:read'],
        90,
        'reauth-token',
      )
      expect(screen.getByText('New RSS Reader')).toBeInTheDocument()
      expect(screen.getByText('Save your API key - it will only be shown once')).toBeInTheDocument()
    })

    // Test clipboard copy
    const copyButton = screen.getByLabelText('Copy API key')
    await act(async () => {
      fireEvent.click(copyButton)
    })
    expect(document.querySelector('[data-pw="api-keys-created-alert"]')).not.toBeNull()
    expect(document.querySelector('[data-pw="api-keys-created-raw-key-input"]')).toHaveValue(
      'voucha_rss_789_full_secret_value',
    )

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('voucha_rss_789_full_secret_value')

    const dismissButton = screen.getByRole('button', { name: /Dismiss/i })
    fireEvent.click(dismissButton)
    expect(
      screen.queryByText('Save your API key - it will only be shown once'),
    ).not.toBeInTheDocument()
  })

  it('supports revoking an API key with confirmation', async () => {
    render(<ApiKeysManager {...managerProps} />)

    const revokeButton = await screen.findByRole('button', { name: /Revoke/i })
    fireEvent.click(revokeButton)

    // Confirm prompt should be visible
    expect(screen.getByText('Revoke key?')).toBeInTheDocument()

    const cancelButton = screen.getByRole('button', { name: /Cancel/i })
    fireEvent.click(cancelButton)
    expect(screen.queryByText('Revoke key?')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Revoke/i }))
    const confirmButton = screen.getByRole('button', { name: /Confirm/i })
    await act(async () => {
      fireEvent.click(confirmButton)
    })

    await waitFor(() => {
      expect(mockRevoke).toHaveBeenCalledWith('key-1')
      expect(mockToastSuccess).toHaveBeenCalledWith('API key revoked')
      expect(screen.getByText('FeedReader').closest('li')).toHaveAttribute(
        'data-pw',
        'api-key-revoked-row',
      )
    })
  })

  it('keeps the next revoke prompt open when the first revoke finishes', async () => {
    const revoke = Promise.withResolvers<void>()
    mockRevoke.mockReturnValueOnce(revoke.promise)
    const nextKey = { ...initialApiKeys[0]!, id: 'key-3', label: 'NextReader' }
    render(
      <ApiKeysManager
        {...managerProps}
        initialData={{
          ...managerProps.initialData,
          results: [initialApiKeys[0]!, nextKey],
        }}
      />,
    )
    const revokeButtons = screen.getAllByRole('button', { name: 'Revoke' })
    fireEvent.click(revokeButtons[0]!)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(mockRevoke).toHaveBeenCalledWith('key-1'))
    fireEvent.click(revokeButtons[1]!)
    await act(async () => {
      revoke.resolve()
      await revoke.promise
    })

    expect(screen.getByText('FeedReader').closest('li')).toHaveAttribute(
      'data-pw',
      'api-key-revoked-row',
    )
    expect(screen.getByText('NextReader').closest('li')).toContainElement(
      screen.getByRole('button', { name: 'Confirm' }),
    )
  })
})

function restoreNavigatorClipboard() {
  if (originalClipboardDescriptor) {
    Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor)
  } else {
    Reflect.deleteProperty(navigator, 'clipboard')
  }
}
