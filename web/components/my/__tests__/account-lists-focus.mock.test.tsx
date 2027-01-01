import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createTranslator, type MessageKey } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiKey } from '@/types/api-keys'
import type { ListResponse } from '@/types/api-responses'
import type { OAuthApp, OAuthGrant } from '@/types/oauth-apps'
import grantsFixture from '../../../../api-fixtures/v1/responses/native.my.oauth-grants.paginated.json'
import appsFixture from '../../../../api-fixtures/v1/responses/web.my.oauth-apps.paginated.json'

let translate!: (key: MessageKey, params?: Record<string, unknown>) => string

vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => translate,
}))

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { success: vi.fn<VitestLooseMock>(), error: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)

vi.mock(import('@/lib/api/client'), () => ({
  getHouseholdMembershipsClient: vi.fn<VitestLooseMock>(),
  removeHouseholdMembership: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/oauth-grants'), () => ({
  getOAuthGrants: vi.fn<VitestLooseMock>(),
  revokeOAuthGrant: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/oauth-apps'), () => ({
  createOAuthApp: vi.fn<VitestLooseMock>(),
  getOAuthApps: vi.fn<VitestLooseMock>(),
  revokeOAuthApp: vi.fn<VitestLooseMock>(),
  rotateOAuthAppSecret: vi.fn<VitestLooseMock>(),
  updateOAuthApp: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/api-keys'), () => ({
  createApiKey: vi.fn<VitestLooseMock>(),
  getApiKeys: vi.fn<VitestLooseMock>(),
  rotateApiKey: vi.fn<VitestLooseMock>(),
  revokeApiKey: vi.fn<VitestLooseMock>(),
}))

import { revokeApiKey } from '@/lib/api/client/api-keys'
import { revokeOAuthApp } from '@/lib/api/client/oauth-apps'
import { revokeOAuthGrant } from '@/lib/api/client/oauth-grants'
import { makeMembership, makeSection } from '@/test-helpers/components/my/household-manager'
import { BusyButtonFocus } from '@/lib/focus/busy-button-focus'
import { ApiKeysManager } from '../api-keys-manager'
import { ConnectedAppsManager } from '../connected-apps-manager'
import { HouseholdSectionController } from '../household-section-controller'
import { OAuthAppsManager } from '../oauth-apps-manager'

const lastPage = { has_next_page: false, end_cursor: null, start_cursor: null }
const scopeCatalog = { scopes: [], audiences: [] }
const grant = (grantsFixture as ListResponse<OAuthGrant>).results[0]!
const app = (appsFixture as ListResponse<OAuthApp>).results[0]!

const apiKey: ApiKey = {
  id: 'one',
  label: 'Reader one',
  prefix: 'rss_live_1',
  type: 'rss',
  permissions: ['rss:read'],
  created_at: '2023-01-01T00:00:00Z',
  updated_at: '2023-01-01T00:00:00Z',
  last_used_at: null,
  revoked_at: null,
  expires_at: null,
  replaced_by_api_key_id: null,
  expiry_reminder_sent_at: null,
}

/** Presses a button the way a keyboard does. jsdom keeps the focus on a button that is disabled. */
function press(name: string, index = 0) {
  const button = screen.getAllByRole('button', { name })[index]!
  button.focus()
  fireEvent.keyDown(button, { key: 'Enter' })
  fireEvent.click(button)
  if (button.matches(':disabled')) button.blur()
}

describe('keyboard focus on app, key and household lists', () => {
  beforeAll(() => {
    translate = createTranslator('en', enMessages)
  })

  beforeEach(() => {
    vi.mocked(revokeOAuthGrant).mockResolvedValue(undefined as never)
    vi.mocked(revokeOAuthApp).mockResolvedValue(undefined as never)
    vi.mocked(revokeApiKey).mockResolvedValue(undefined as never)
  })

  it('follows revoking connected apps down to the empty list', async () => {
    render(
      <ConnectedAppsManager
        initialData={{
          results: [
            { ...grant, id: 'one' },
            { ...grant, id: 'two' },
          ],
          page_info: lastPage,
        }}
      />,
    )
    press('Revoke access')
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
    press('Cancel')
    expect(screen.getAllByRole('button', { name: 'Revoke access' })[0]).toHaveFocus()
    press('Revoke access')
    press('Confirm')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Revoke access' })).toHaveFocus())
    press('Revoke access')
    press('Confirm')
    await waitFor(() =>
      expect(screen.getByText('No apps have access to your account.')).toHaveFocus(),
    )
  })

  it('returns to a connected app that could not be revoked', async () => {
    vi.mocked(revokeOAuthGrant).mockRejectedValue(new Error('offline'))
    render(<ConnectedAppsManager initialData={{ results: [grant], page_info: lastPage }} />)
    press('Revoke access')
    press('Confirm')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Revoke access' })).toHaveFocus())
  })

  it('does not land on the confirm button of another app', async () => {
    render(
      <ConnectedAppsManager
        initialData={{
          results: [
            { ...grant, id: 'one' },
            { ...grant, id: 'two' },
          ],
          page_info: lastPage,
        }}
      />,
    )
    press('Revoke access', 1)
    press('Revoke access')
    press('Confirm')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument()
  })

  it('follows editing and revoking OAuth apps', async () => {
    render(
      <OAuthAppsManager
        initialData={{
          results: [
            { ...app, id: 'one' },
            { ...app, id: 'two' },
          ],
          page_info: lastPage,
        }}
        scopeCatalog={scopeCatalog}
      />,
    )
    press('Edit')
    expect(screen.getAllByLabelText('App name')[0]).toHaveFocus()
    press('Cancel')
    expect(screen.getAllByRole('button', { name: 'Edit' })[0]).toHaveFocus()
    press('Revoke', 1)
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
    press('Confirm')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus())
    press('Revoke')
    press('Confirm')
    await waitFor(() =>
      expect(screen.getByText('You have not registered any OAuth apps.')).toHaveFocus(),
    )
  })

  it('follows revoking API keys and opening the form for a new one', async () => {
    render(
      <ApiKeysManager
        initialData={{
          results: [apiKey, { ...apiKey, id: 'two', label: 'Reader two' }],
          page_info: lastPage,
        }}
        scopeCatalog={scopeCatalog}
      />,
    )
    press('Revoke')
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
    press('Cancel')
    expect(screen.getAllByRole('button', { name: 'Revoke' })[0]).toHaveFocus()
    press('Revoke')
    press('Confirm')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Revoke' })).toHaveFocus())
    press('Revoke')
    press('Confirm')
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create API Key' })).toHaveFocus(),
    )
    press('Create API Key')
    expect(screen.getByRole('radio', { name: 'RSS feed' })).toHaveFocus()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Create API Key' })).toHaveFocus()
  })

  it('locks Cancel while an API key revoke runs and stays on Confirm when it fails', async () => {
    const revoke = Promise.withResolvers<never>()
    vi.mocked(revokeApiKey).mockReturnValueOnce(revoke.promise)
    render(
      <>
        {/* Part of every page; it gives the focus back to a button that a request disabled. */}
        <BusyButtonFocus />
        <ApiKeysManager
          initialData={{ results: [apiKey], page_info: lastPage }}
          scopeCatalog={scopeCatalog}
        />
      </>,
    )
    press('Revoke')
    press('Confirm')
    expect(document.body).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    revoke.reject(new Error('offline'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus())
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    press('Cancel')
    expect(screen.getByRole('button', { name: 'Revoke' })).toHaveFocus()
  })

  it('follows removing household members down to the empty list', () => {
    render(
      <HouseholdSectionController
        onFinancialAccessChange={() => undefined}
        initialSection={makeSection({
          memberships: [makeMembership({ id: 'one' }), makeMembership({ id: 'two' })],
        })}
        sharedCount={0}
        sharedIndex={0}
      />,
    )
    press('Remove')
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus()
    press('Cancel')
    expect(screen.getAllByRole('button', { name: 'Remove' })[0]).toHaveFocus()
    press('Remove')
    press('Confirm')
    expect(screen.getByRole('button', { name: 'Remove' })).toHaveFocus()
    press('Remove')
    press('Confirm')
    expect(screen.getByText('No members yet.')).toHaveFocus()
  })
})
