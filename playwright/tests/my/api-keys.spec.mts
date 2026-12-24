import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { randomUUID } from 'node:crypto'
import { expect, test, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { confirmAccountChange } from '../../helpers/account-confirmation.mts'
import { requireTestValue } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { insertTestTotpAuthenticator } from '../../../backend/test-helpers/entities/totp.mts'

let ordinaryOwnerId = ''

test.describe('My API Keys Page', () => {
  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    ordinaryOwnerId = requireTestValue(
      await createTestUser(),
      'Failed to create API-key lifetime owner',
    ).id
  })

  test.use({ storageState: AUTH_STATE })

  /** Issuing a key asks the member to confirm, so those tests use an owner of their own. */
  async function openOwnApiKeys(page: Page): Promise<string> {
    const user = await withCleanUser(page)
    await insertTestTotpAuthenticator(user.id, randomUUID())
    await navigateTo(page, '/my/api-keys')
    return user.id
  }

  test.beforeEach(async ({ page }) => {
    await navigateTo(page, '/my/api-keys')
  })

  test('unauthenticated user is redirected to login', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/my/api-keys')
    await expect(page).toHaveURL('/login?next=%2Fmy%2Fapi-keys')
  })

  test('displays API Keys heading', async ({ page }) => {
    await expect(page.getByTestId('settings-page-header-title')).toContainText('API Keys')
  })

  test('displays example RSS URL', async ({ page }) => {
    await expect(page.getByTestId('api-keys-example-rss')).toBeVisible()
    await expect(page.getByTestId('api-keys-example-rss')).toContainText('/rss/posts')
  })

  test('shows create form when Create API Key is clicked', async ({ page }) => {
    await page.getByTestId('api-keys-create-button').click()
    await expect(page.getByTestId('api-keys-create-confirm-button')).toBeVisible()
    await expect(page.getByTestId('api-keys-create-cancel-button')).toBeVisible()
    await expect(page.getByTestId('api-keys-create-label-input')).toBeVisible()
    await expect(page.getByTestId('api-keys-lifetime-30')).toBeChecked()
    await expect(page.getByTestId('api-keys-lifetime-90')).toBeVisible()
    await expect(page.getByTestId('api-keys-lifetime-365')).toHaveCount(0)
    await expect(page.getByTestId('api-keys-lifetime-none')).toHaveCount(0)
  })

  test('ordinary owners default to 90 days and can select no expiry', async ({ page }) => {
    await loginAsUser(page, ordinaryOwnerId)
    await navigateTo(page, '/my/api-keys')
    await page.getByTestId('api-keys-create-button').click()
    await expect(page.getByTestId('api-keys-lifetime-90')).toBeChecked()
    await expect(page.getByTestId('api-keys-lifetime-365')).toBeVisible()
    await page.getByTestId('api-keys-lifetime-none').click()
    await expect(page.getByTestId('api-keys-lifetime-none')).toBeChecked()
  })

  test('Create button is disabled when label is empty', async ({ page }) => {
    await page.getByTestId('api-keys-create-button').click()
    await expect(page.getByTestId('api-keys-create-confirm-button')).toBeDisabled()
  })

  test('Create button is enabled when label is filled', async ({ page }) => {
    await page.getByTestId('api-keys-create-button').click()
    await page.getByTestId('api-keys-create-label-input').pressSequentially('My test key')
    await expect(page.getByTestId('api-keys-create-confirm-button')).toBeEnabled()
  })

  test('Cancel hides the create form', async ({ page }) => {
    await page.getByTestId('api-keys-create-button').click()
    await expect(page.getByTestId('api-keys-create-label-input')).toBeVisible()

    await page.getByTestId('api-keys-create-cancel-button').click()
    await expect(page.getByTestId('api-keys-create-button')).toBeVisible()
    await expect(page.getByTestId('api-keys-create-label-input')).toBeHidden()
  })

  test('keeps the typed label when confirmation is cancelled', async ({ page }) => {
    await openOwnApiKeys(page)
    await page.getByTestId('api-keys-create-button').click()
    await page.getByTestId('api-keys-create-label-input').pressSequentially('Unconfirmed key')
    await page.getByTestId('api-keys-create-confirm-button').click()
    await expect(page.getByTestId('mfa-reauth-dialog-description')).toContainText(
      'before creating or rotating an API key',
    )
    await page.getByTestId('mfa-reauth-dialog-cancel-button').click()

    await expect(page.getByTestId('mfa-reauth-dialog')).toBeHidden()
    await expect(page.getByTestId('api-keys-create-label-input')).toHaveValue('Unconfirmed key')
    await expect(page.getByTestId('api-keys-created-alert')).toBeHidden()
  })

  test('selects expiry and rotates while showing the replacement once', async ({ page }) => {
    const userId = await openOwnApiKeys(page)
    const label = `Playwright rotation ${randomUUID()}`
    await page.getByTestId('api-keys-create-button').click()
    await page.getByTestId('api-keys-lifetime-30').click()
    await page.getByTestId('api-keys-create-label-input').pressSequentially(label)
    await page.getByTestId('api-keys-create-confirm-button').click()
    await confirmAccountChange(page, userId)
    const rawInput = page.getByTestId('api-keys-created-raw-key-input')
    await expect(rawInput).toBeVisible()
    const original = await rawInput.inputValue()
    await page.getByTestId('api-keys-dismiss-raw-key-button').click()
    const row = page.getByTestId('api-key-active-row').filter({ hasText: label })
    await row.getByTestId('api-key-rotate').click()
    await confirmAccountChange(page, userId)
    await expect(rawInput).toBeVisible()
    await expect(rawInput).not.toHaveValue(original)
    await expect(row).toHaveCount(2)
    await expect(row.filter({ hasText: 'Replaced' })).toHaveCount(1)
    await page.getByTestId('api-keys-dismiss-raw-key-button').click()
    await expect(rawInput).toBeHidden()
  })

  test('created API key is shown once and can be revoked', async ({ page }) => {
    const userId = await openOwnApiKeys(page)
    const label = `Playwright RSS ${randomUUID()}`

    await page.getByTestId('api-keys-create-button').click()
    const labelInput = page.getByTestId('api-keys-create-label-input')
    const confirmButton = page.getByTestId('api-keys-create-confirm-button')
    await labelInput.fill(label)
    await expect(labelInput).toHaveValue(label)
    await expect(confirmButton).toBeEnabled()
    const createResponsePromise = page.waitForResponse(response => {
      return (
        response.url().includes('/api/v1/my/api-keys') && response.request().method() === 'POST'
      )
    })
    await confirmButton.click()
    await confirmAccountChange(page, userId)
    const createResponse = await createResponsePromise
    expect(createResponse.status(), await createResponse.text()).toBe(201)

    await expect(page.getByTestId('api-keys-created-alert')).toBeVisible()
    const rawKey = await page.getByTestId('api-keys-created-raw-key-input').inputValue()
    expect(rawKey).toMatch(/^voucha_rss_/)
    await expect(page.getByTestId('api-keys-copy-raw-key-button')).toBeVisible()
    await expect(page.getByTestId('api-key-active-row').filter({ hasText: label })).toBeVisible()

    await page.getByTestId('api-keys-dismiss-raw-key-button').click()
    await expect(page.getByTestId('api-keys-created-alert')).toBeHidden()
    await reloadPage(page)
    // page.reload() only waits for the 'load' event; React hasn't necessarily
    // hydrated yet, so the click below can fire before React attaches its
    // onClick handler, silently dropping it. See navigateTo(), which does the
    // same wait after every navigation.
    await waitForBelowFoldHydration(page)
    await expect(page.getByTestId('api-key-active-row').filter({ hasText: label })).toBeVisible()
    await expect(page.getByTestId('api-keys-created-alert')).toBeHidden()

    const keyRow = page.getByTestId('api-key-active-row').filter({ hasText: label })
    await keyRow.getByTestId('api-key-revoke-start').click()
    await expect(keyRow.getByTestId('api-key-revoke-cancel')).toBeVisible()
    await keyRow.getByTestId('api-key-revoke-confirm').click()
    await expect(page.getByTestId('api-key-revoked-row').filter({ hasText: label })).toBeVisible()
  })

  test('creates an MCP key with scopes picked from the catalogue', async ({ page }) => {
    const userId = await openOwnApiKeys(page)
    const label = `Playwright MCP ${randomUUID()}`

    await page.getByTestId('api-keys-create-button').click()
    await page.getByTestId('api-keys-create-type-mcp').click()
    const picker = page.getByTestId('api-key-scope-picker')
    await expect(picker).toBeVisible()

    await expect(picker.getByTestId('scope-checkbox-mcp.user:read')).toBeVisible()

    await picker.getByTestId('scope-checkbox-cards:write').click()
    await expect(picker.getByTestId('scope-checkbox-cards:read')).toBeChecked()
    await page.getByTestId('api-keys-create-label-input').pressSequentially(label)
    const createResponsePromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/my/api-keys') && response.request().method() === 'POST',
    )
    await page.getByTestId('api-keys-create-confirm-button').click()
    await confirmAccountChange(page, userId)
    const createResponse = await createResponsePromise
    expect(createResponse.status(), await createResponse.text()).toBe(201)

    const rawKey = await page.getByTestId('api-keys-created-raw-key-input').inputValue()
    expect(rawKey).toMatch(/^voucha_mcp_/)
    await page.getByTestId('api-keys-dismiss-raw-key-button').click()
    const keyRow = page.getByTestId('api-key-active-row').filter({ hasText: label })
    await expect(keyRow).toContainText('cards:read')
    await expect(keyRow).toContainText('cards:write')

    await keyRow.getByTestId('api-key-revoke-start').click()
    await keyRow.getByTestId('api-key-revoke-confirm').click()
    await expect(page.getByTestId('api-key-revoked-row').filter({ hasText: label })).toBeVisible()
  })

  test('switches MCP servers without carrying scopes into the new key', async ({ page }) => {
    const userId = await openOwnApiKeys(page)
    const label = `Playwright brand ${randomUUID()}`
    await page.getByTestId('api-keys-create-button').click()
    await page.getByTestId('api-keys-create-type-mcp').click()
    const picker = page.getByTestId('api-key-scope-picker')
    const audienceSelect = page.getByTestId('api-keys-create-audience-select')

    await picker.getByTestId('scope-checkbox-mcp.user:read').click()
    await expect(picker.getByTestId('scope-checkbox-mcp.user:read')).toBeChecked()
    await audienceSelect.click()
    await page.getByRole('listbox').getByRole('option', { name: 'Brand tools' }).click()
    await expect(audienceSelect).toContainText('Brand tools')
    await expect(picker.getByTestId('scope-checkbox-mcp.user:read')).toHaveCount(0)
    await page.getByTestId('api-keys-create-label-input').pressSequentially(label)
    await expect(page.getByTestId('api-keys-create-confirm-button')).toBeDisabled()

    await picker.getByTestId('scope-checkbox-topic-claims:read').click()
    const createResponsePromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/my/api-keys') && response.request().method() === 'POST',
    )
    await page.getByTestId('api-keys-create-confirm-button').click()
    await confirmAccountChange(page, userId)
    const createResponse = await createResponsePromise
    expect(createResponse.status(), await createResponse.text()).toBe(201)

    await page.getByTestId('api-keys-dismiss-raw-key-button').click()
    const keyRow = page.getByTestId('api-key-active-row').filter({ hasText: label })
    await expect(keyRow).toContainText('topic-claims:read')
    await expect(keyRow).not.toContainText('mcp.user:read')
  })

  test('describes the exact own-private relation permission', async ({ page }) => {
    await page.getByTestId('api-keys-create-button').click()
    await page.getByTestId('api-keys-create-type-mcp').click()
    const picker = page.getByTestId('api-key-scope-picker')
    const privateWrite = picker.getByTestId('scope-checkbox-post-relations.owned-private:write')

    // Administrator MCP access is OAuth-only, so API keys never offer admin scopes.
    await expect(picker.getByTestId('scope-checkbox-mcp.admin:read')).toHaveCount(0)

    await expect(picker.getByTestId('scope-private-post-relations-permission')).toContainText(
      'Allow this credential to add relations and tags to your own private posts.',
    )
    await privateWrite.click()
    await expect(privateWrite).toBeChecked()
    await expect(picker.getByTestId('scope-checkbox-entity-relations:write')).toBeChecked()
    await expect(picker.getByTestId('scope-checkbox-entity-relations:read')).toBeChecked()
  })
})
