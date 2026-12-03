import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { randomSuffix, generateTotpCode } from 'vouchington-tooling/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { confirmAccountChange } from '../../helpers/account-confirmation.mts'
import { insertTestTotpAuthenticator } from '../../../backend/test-helpers/entities/totp.mts'

async function performSetupFlow(page: Page, userId: string, name: string): Promise<string> {
  const addButton = page.getByTestId('totp-add-authenticator-button')
  await addButton.scrollIntoViewIfNeeded()
  await waitForBelowFoldHydration(page)
  await addButton.click()
  await page.getByTestId('totp-setup-name-input').pressSequentially(name)
  const setupResponse = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/v1/auth/totp' &&
      response.request().method() === 'POST',
  )
  await page.getByTestId('totp-start-setup-button').click()
  await confirmAccountChange(page, userId)
  const setup = (await (await setupResponse).json()) as {
    authenticator: { id: string }
    secret: string
  }
  await expect(page.getByTestId('totp-setup-qr-prompt')).toBeVisible()
  const verification = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/v1/auth/totp/setup/verification' &&
      response.request().method() === 'POST',
  )
  await page.getByTestId('setup-flow-confirm-identity').click()
  await confirmAccountChange(page, userId)
  await expect(page.getByTestId('setup-flow-verify-and-save')).toBeVisible()
  const freshCode = await generateTotpCode(page, setup.secret)
  await page.locator('input[inputmode="numeric"]').pressSequentially(freshCode)
  await verification
  await expect(page.getByTestId(`totp-authenticator-item-${setup.authenticator.id}`)).toBeVisible()
  return setup.authenticator.id
}

test.describe('TOTP authenticator management', () => {
  let userId: string

  test.beforeEach(async ({ page }) => {
    const user = await withCleanUser(page)
    userId = user.id
    await insertTestTotpAuthenticator(userId, randomSuffix())
    await navigateTo(page, '/my/identity')
  })

  test('shows Authenticator Apps section', async ({ page }) => {
    await expect(page.getByTestId('totp-manager-heading')).toBeVisible()
    await expect(page.getByTestId('totp-add-authenticator-button')).toBeVisible()
  })

  test('adds a TOTP authenticator after confirming both stages', async ({ page }) => {
    const id = await performSetupFlow(page, userId, `Playwright App ${randomSuffix()}`)
    await expect(page.getByTestId(`totp-authenticator-item-${id}`)).toBeVisible()
  })

  test('cancels authenticator setup before and after creating a secret', async ({ page }) => {
    await page.getByTestId('totp-add-authenticator-button').click()
    await page.getByTestId('setup-flow-name-cancel').click()
    await expect(page.getByTestId('totp-add-authenticator-button')).toBeVisible()

    await page.getByTestId('totp-add-authenticator-button').click()
    const setupResponse = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/auth/totp' &&
        response.request().method() === 'POST',
    )
    await page.getByTestId('totp-start-setup-button').click()
    await confirmAccountChange(page, userId)
    await setupResponse
    await expect(page.getByTestId('totp-setup-qr-prompt')).toBeVisible()
    await expect(page.getByTestId('setup-flow-confirm-identity')).toBeEnabled()
    await expect(page.locator('input[inputmode="numeric"]')).toHaveCount(0)
    await page.getByTestId('setup-flow-verify-cancel').click()
    await expect(page.getByTestId('totp-add-authenticator-button')).toBeVisible()
  })

  test('renames a TOTP authenticator', async ({ page }) => {
    const authenticator = await insertTestTotpAuthenticator(userId, randomSuffix())
    const newName = `Renamed App ${randomSuffix()}`
    await navigateTo(page, '/my/identity')
    const item = page.getByTestId(`totp-authenticator-item-${authenticator.id}`)
    await item.getByTestId('totp-rename-button').click()
    const input = item.getByTestId('totp-rename-input')
    await input.clear()
    await input.pressSequentially(newName)
    await item.getByTestId('totp-rename-save').click()
    await expect(item.getByTestId('totp-authenticator-name')).toHaveText(newName)
  })

  test('cancels renaming and removal without changing the authenticator', async ({ page }) => {
    const authenticator = await insertTestTotpAuthenticator(userId, randomSuffix())
    await navigateTo(page, '/my/identity')
    const item = page.getByTestId(`totp-authenticator-item-${authenticator.id}`)
    const originalName = await item.getByTestId('totp-authenticator-name').textContent()

    await item.getByTestId('totp-rename-button').click()
    await item.getByTestId('totp-rename-input').fill(`Cancelled ${randomSuffix()}`)
    await item.getByTestId('totp-rename-cancel').click()
    await expect(item.getByTestId('totp-authenticator-name')).toHaveText(originalName!)

    await item.getByTestId('totp-remove-button').click()
    await item.getByTestId('totp-remove-cancel').click()
    await expect(item.getByTestId('totp-remove-confirm-button')).toBeHidden()
    await expect(item.getByTestId('totp-authenticator-name')).toHaveText(originalName!)
  })

  test('keeps a factor when fresh confirmation is cancelled', async ({ page }) => {
    const authenticator = await insertTestTotpAuthenticator(userId, randomSuffix())
    await navigateTo(page, '/my/identity')
    const item = page.getByTestId(`totp-authenticator-item-${authenticator.id}`)
    await item.getByTestId('totp-remove-button').click()
    await item.getByTestId('totp-remove-confirm-button').click()
    const dialog = page.getByTestId('mfa-reauth-dialog')
    await expect(dialog).toBeVisible()
    await page.getByTestId('mfa-reauth-dialog-cancel-button').click()
    await expect(dialog).toBeHidden()
    await expect(item).toBeVisible()
  })
})
