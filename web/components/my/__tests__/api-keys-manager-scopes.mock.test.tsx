import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createTranslator, type MessageKey } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import type { ReactNode } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '@/lib/auth/auth-provider'
import { nativeSelectMock } from '@/test-helpers/native-select-mock'
import type { ScopeCatalogResponse } from '@/types/scopes'
import { toast } from 'sonner'
import issuedApiKey from '../../../../api-fixtures/v1/responses/native.my.api-keys.create.json'
import rotatedApiKey from '../../../../api-fixtures/v1/responses/native.my.api-keys.rotate.json'
import { ApiKeysManager } from '../api-keys-manager'
import scopeCatalogFixture from '../../../../api-fixtures/v1/responses/shared.scopes.catalog.json'

let translate!: (key: MessageKey, params?: Record<string, unknown>) => string
vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => translate,
}))
vi.mock(import('@/components/ui/select'), () => nativeSelectMock())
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

vi.mock(import('@/lib/api/client/api-keys'), () => ({
  createApiKey: vi.fn<VitestLooseMock>(),
  getApiKeys: vi.fn<VitestLooseMock>(),
  rotateApiKey: vi.fn<VitestLooseMock>(),
  revokeApiKey: vi.fn<VitestLooseMock>(),
}))

import { createApiKey, getApiKeys, rotateApiKey } from '@/lib/api/client/api-keys'

const mockCreate = vi.mocked(createApiKey)
const mockGet = vi.mocked(getApiKeys)
const scopeCatalog: ScopeCatalogResponse = {
  ...(scopeCatalogFixture as ScopeCatalogResponse),
  scopes: (scopeCatalogFixture as ScopeCatalogResponse).scopes.map(entry => ({
    ...entry,
    description_key:
      entry.resource === 'mcp.admin'
        ? 'mcp_admin_full_access'
        : entry.resource === 'mcp.user'
          ? 'mcp_user_full_access'
          : entry.resource === 'financial-profile'
            ? entry.action === 'read'
              ? 'financial_profile_read'
              : 'financial_profile_write'
            : entry.resource === 'spending'
              ? entry.action === 'read'
                ? 'spending_read'
                : 'spending_write'
              : entry.resource === 'households'
                ? entry.action === 'read'
                  ? 'households_read'
                  : 'households_write'
                : null,
  })),
}

function asAdmin(children: ReactNode) {
  return (
    <AuthProvider
      initialUser={{ id: 'admin-user', roles: ['administrator'], account_type: 'official' }}
    >
      {children}
    </AuthProvider>
  )
}

const lastPage = { has_next_page: false, end_cursor: null, start_cursor: null }
const managerProps = {
  scopeCatalog,
  initialData: { results: [], page_info: lastPage },
}
async function openMcpForm(ui: ReactNode = <ApiKeysManager {...managerProps} />) {
  render(ui)
  fireEvent.click(await screen.findByRole('button', { name: /Create API Key/i }))
  fireEvent.click(screen.getByRole('radio', { name: 'MCP server' }))
}

function checkbox(name: string) {
  return screen.getByRole('checkbox', { name })
}

async function createWithLabel(label: string) {
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: label } })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Create$/ }))
  })
}

describe('ApiKeysManager scope selection', () => {
  beforeAll(() => {
    translate = createTranslator('en', enMessages)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockCreate.mockResolvedValue({
      raw_key: 'voucha_mcp_fixture_secret',
      api_key: {
        id: 'key-mcp',
        label: 'Agent key',
        prefix: 'mcp_live_fixture',
        type: 'mcp',
        permissions: ['mcp.user:read', 'mcp.user:write'],
        created_at: '2026-05-22T04:00:00Z',
        updated_at: '2026-05-22T04:00:00Z',
        last_used_at: null,
        revoked_at: null,
        expires_at: null,
        replaced_by_api_key_id: null,
        expiry_reminder_sent_at: null,
      },
    })
  })

  it('describes each financial read and write permission', async () => {
    await openMcpForm()
    expect(screen.getByText(/Read your credit score range/)).toBeInTheDocument()
    expect(screen.getByText(/Update your credit score range/)).toBeInTheDocument()
    expect(screen.getByText(/Read your spending categories/)).toBeInTheDocument()
    expect(screen.getByText(/Add, update or remove your spending categories/)).toBeInTheDocument()
  })

  it('describes each household permission', async () => {
    await openMcpForm()
    expect(screen.getByText('See your households and their members')).toBeInTheDocument()
    expect(
      screen.getByText('Create and delete your households and change their members'),
    ).toBeInTheDocument()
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

  it('creates a user MCP key with a write scope and its required read scope', async () => {
    await openMcpForm()

    fireEvent.click(checkbox('mcp.user Write'))
    expect(checkbox('mcp.user Read')).toBeChecked()
    await createWithLabel('Agent key')

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith(
        'Agent key',
        'mcp',
        ['mcp.user:read', 'mcp.user:write'],
        90,
      )
    })
  })

  it('describes and submits the exact own-private relation permission with its prerequisites', async () => {
    await openMcpForm()

    expect(
      screen.getByText(
        'Allow this credential to add relations and tags to your own private posts.',
      ),
    ).toBeInTheDocument()
    fireEvent.click(checkbox('post-relations.owned-private Write'))
    expect(checkbox('entity-relations Read')).toBeChecked()
    expect(checkbox('entity-relations Write')).toBeChecked()
    await createWithLabel('Private relation key')

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith(
        'Private relation key',
        'mcp',
        ['entity-relations:read', 'entity-relations:write', 'post-relations.owned-private:write'],
        90,
      )
    })
  })

  it('keeps Create disabled until an MCP key has a scope', async () => {
    await openMcpForm()
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Agent key' } })

    expect(screen.getByRole('button', { name: /^Create$/ })).toBeDisabled()
    fireEvent.click(checkbox('cards Read'))
    expect(screen.getByRole('button', { name: /^Create$/ })).toBeEnabled()
  })

  it('drops a write scope when its read scope is unchecked', async () => {
    await openMcpForm()

    fireEvent.click(checkbox('cards Write'))
    fireEvent.click(checkbox('cards Read'))

    expect(checkbox('cards Read')).not.toBeChecked()
    expect(checkbox('cards Write')).not.toBeChecked()
  })

  it.each([
    ['non-admin users', undefined],
    ['administrators', asAdmin(<ApiKeysManager {...managerProps} />)],
  ])('offers only the three API-key audiences to %s', async (_label, ui) => {
    await openMcpForm(ui)

    expect(screen.getByRole('combobox', { name: 'MCP server' })).toHaveValue('user')
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual([
      'Your account',
      'Community moderation',
      'Brand tools',
    ])
    expect(screen.queryByRole('checkbox', { name: 'mcp.admin Read' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'mcp.admin Write' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'mcp.user Read' })).toBeInTheDocument()
  })

  it('drops old scopes when the server changes and submits only the selected audience', async () => {
    await openMcpForm()
    fireEvent.click(checkbox('mcp.user Read'))
    fireEvent.change(screen.getByRole('combobox', { name: 'MCP server' }), {
      target: { value: 'brand' },
    })
    expect(screen.queryByRole('checkbox', { name: 'mcp.user Read' })).not.toBeInTheDocument()
    expect(checkbox('topic-claims Read')).not.toBeChecked()
    fireEvent.click(checkbox('topic-claims Read'))
    await createWithLabel('Brand agent')
    await waitFor(() =>
      expect(mockCreate).toHaveBeenCalledWith('Brand agent', 'mcp', ['topic-claims:read'], 90),
    )
  })

  it('renders the user catalogue description through localized copy', async () => {
    await openMcpForm()

    expect(screen.getByText(/excluding financial profile and spending/)).toBeInTheDocument()
    expect(screen.queryByText('Full administrator MCP access')).not.toBeInTheDocument()
  })

  it('uses an API-key-type-specific label example', async () => {
    render(<ApiKeysManager {...managerProps} />)
    fireEvent.click(await screen.findByRole('button', { name: /Create API Key/i }))

    expect(screen.getByPlaceholderText('e.g. My RSS reader')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'MCP server' }))
    expect(screen.getByPlaceholderText('e.g. Claude Code')).toBeInTheDocument()
  })
})
