import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import {
  confirmAccountChange,
  confirmAccountChangeWithEmail,
} from '../../helpers/account-confirmation.mts'
import { insertTestTotpAuthenticator } from '../../../backend/test-helpers/entities/totp.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

async function startTotpSetup(page: Page): Promise<void> {
  await page.getByTestId('totp-add-authenticator-button').click()
  await page.getByTestId('totp-setup-name-input').pressSequentially(`App ${randomSuffix()}`)
  await page.getByTestId('totp-start-setup-button').click()
}

function totpSetupResponse(page: Page) {
  return page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/v1/auth/totp' &&
      response.request().method() === 'POST',
  )
}

test.describe('Confirm it is you dialog', () => {
  test('shows no method selector when email is the only method', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/identity')

    await startTotpSetup(page)

    const dialog = page.getByTestId('mfa-reauth-dialog')
    await expect(dialog.getByTestId('verification-panes-email-send-code')).toBeVisible()
    await expect(dialog.getByTestId(/^method-selector-/)).toHaveCount(0)
  })

  test('shows the method selector when several methods are available', async ({ page }) => {
    const user = await withCleanUser(page)
    await insertTestTotpAuthenticator(user.id, randomSuffix())
    await navigateTo(page, '/my/identity')

    await startTotpSetup(page)

    const dialog = page.getByTestId('mfa-reauth-dialog')
    await expect(dialog.getByTestId('method-selector-authenticator-app')).toBeVisible()
    await expect(dialog.getByTestId('method-selector-email-verification')).toBeVisible()
  })

  test('sends a fresh email code right after the previous one was used', async ({ page }) => {
    const user = await withCleanUser(page)
    await navigateTo(page, '/my/identity')

    const firstSetup = totpSetupResponse(page)
    await startTotpSetup(page)
    await confirmAccountChangeWithEmail(page, user)
    expect((await firstSetup).ok()).toBe(true)

    await page.getByTestId('setup-flow-confirm-identity').click()
    const dialog = page.getByTestId('mfa-reauth-dialog')
    await expect(dialog.getByTestId('verification-panes-email-send-code')).toBeVisible()
    await confirmAccountChangeWithEmail(page, user)
    await expect(page.getByTestId('setup-flow-verify-and-save')).toBeVisible()
  })

  test.describe('Cancelled passkey prompt', () => {
    test.use({
      allowErrorToasts:
        'The test dismisses the browser passkey prompt on purpose, which shows the "Passkey registration was cancelled" error toast',
    })

    test('reuses an unused confirmation after a browser-side failure, then asks again after use', async ({
      page,
    }) => {
      const user = await withCleanUser(page)
      await insertTestTotpAuthenticator(user.id, randomSuffix())
      await page.addInitScript(() => {
        // The user dismisses the browser's passkey prompt: nothing reaches the server.
        const cancelled = new DOMException('The operation was not allowed.', 'NotAllowedError')
        Object.defineProperty(navigator, 'credentials', {
          value: { create: () => Promise.reject(cancelled), get: () => Promise.reject(cancelled) },
          configurable: true,
        })
      })
      await navigateTo(page, '/my/identity')

      await page.getByTestId('add-passkey-button').click()
      await page.getByTestId('create-passkey-button').click()
      await confirmAccountChange(page, user.id)
      await expect(page.locator('[data-sonner-toast]')).toContainText('cancelled')

      const setup = totpSetupResponse(page)
      await startTotpSetup(page)
      expect((await setup).ok()).toBe(true)
      await expect(page.getByTestId('mfa-reauth-dialog')).toBeHidden()

      await page.getByTestId('setup-flow-confirm-identity').click()
      await expect(page.getByTestId('mfa-reauth-dialog')).toBeVisible()
    })
  })
})
