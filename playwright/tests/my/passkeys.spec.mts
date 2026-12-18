import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { confirmAccountChange } from '../../helpers/account-confirmation.mts'
import { insertTestTotpAuthenticator } from '../../../backend/test-helpers/entities/totp.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { addVirtualAuthenticator } from '../../helpers/virtual-authenticator.mts'
import { insertTestPasskey } from '../../../backend/test-helpers/entities/passkeys.mts'

test.describe('Passkey management', () => {
  let userId: string

  test.beforeEach(async ({ page }) => {
    const user = await withCleanUser(page)
    userId = user.id
    await insertTestTotpAuthenticator(userId, randomSuffix())
    await navigateTo(page, '/my/identity')
  })

  test('shows passkeys section', async ({ page }) => {
    await expect(page.getByTestId('passkeys-heading')).toBeVisible()
    await expect(page.getByTestId('add-passkey-button')).toBeVisible()
  })

  test('shows a newly added passkey', async ({ page }) => {
    const passkey = await insertTestPasskey(userId, randomSuffix())

    // Reload the passkeys list to show the newly inserted row.
    await navigateTo(page, '/my/identity')

    await expect(
      page.getByTestId(`passkey-item-${passkey.id}`).getByTestId('passkey-name'),
    ).toContainText(passkey.name)
  })

  test('adds a passkey through the real browser ceremony on the page host', async ({ page }) => {
    await addVirtualAuthenticator(page)
    const name = `Virtual ${randomSuffix()}`

    await page.getByTestId('add-passkey-button').click()
    await page.getByTestId('passkey-name-input').pressSequentially(name)
    const optionsResponse = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/auth/passkeys/registration/options' &&
        response.request().method() === 'POST',
    )
    await page.getByTestId('create-passkey-button').click()
    await confirmAccountChange(page, userId)

    const { options } = (await (await optionsResponse).json()) as {
      options: { rp: { id: string } }
    }
    expect(options.rp.id).toBe(new URL(page.url()).hostname)
    await expect(page.getByTestId('passkey-name').filter({ hasText: name })).toBeVisible()
  })

  test('renames a passkey', async ({ page }) => {
    const renamedName = `Renamed ${randomSuffix()}`

    // Insert passkey directly into the DB to avoid WebAuthn UI timing issues.
    // Same pattern as 'removes a passkey' — direct inserts narrow the window for
    // concurrent test interference to just the navigateTo + Rename + Save cycle.
    const passkey = await insertTestPasskey(userId, randomSuffix())

    // Reload the passkeys list to show the newly inserted row.
    await navigateTo(page, '/my/identity')

    const passkeyItem = page.getByTestId(`passkey-item-${passkey.id}`)
    await passkeyItem.getByTestId('passkey-rename-button').click()

    const renameInput = passkeyItem.getByTestId('passkey-rename-input')
    await renameInput.clear()
    await renameInput.pressSequentially(renamedName)
    await renameInput.evaluate(el => (el.closest('form') as HTMLFormElement).requestSubmit())

    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Passkey renamed',
    )
    await expect(passkeyItem.getByTestId('passkey-name')).toContainText(renamedName)
  })

  test('removes a passkey', async ({ page }) => {
    // Insert both passkeys directly into the DB to avoid WebAuthn UI timing issues.
    // Using the virtual authenticator for 2 passkeys requires WebAuthn.clearCredentials
    // between creations (server excludeCredentials check), which creates a multi-second window
    // where concurrent tests can interfere. Direct inserts (~50ms) narrow this window to
    // just the navigateTo + Remove + Confirm cycle.
    const extraPasskey = await insertTestPasskey(userId, randomSuffix())
    const targetPasskey = await insertTestPasskey(userId, randomSuffix())

    // Reload the passkeys list to show the newly inserted rows.
    await navigateTo(page, '/my/identity')

    const passkeyItem = page.getByTestId(`passkey-item-${targetPasskey.id}`)
    await passkeyItem.getByTestId('passkey-remove-button').click()
    await passkeyItem.getByTestId('passkey-remove-confirm-button').click()
    await confirmAccountChange(page, userId)

    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Passkey removed',
    )
    await expect(page.getByTestId(`passkey-item-${targetPasskey.id}`)).toBeHidden()
    // Extra passkey must still be present (only the target was removed)
    await expect(page.getByTestId(`passkey-item-${extraPasskey.id}`)).toBeVisible()
  })

  test('keeps the selected credential when named-passkey confirmation is cancelled', async ({
    page,
  }) => {
    const target = await insertTestPasskey(userId, randomSuffix())
    await navigateTo(page, '/my/identity')
    const item = page.getByTestId(`passkey-item-${target.id}`)
    await item.getByTestId('passkey-remove-button').click()
    await item.getByTestId('passkey-remove-confirm-button').click()
    const dialog = page.getByTestId('mfa-reauth-dialog')
    await dialog.getByRole('button', { name: 'Passkeys', exact: true }).click()
    const choices = page.getByTestId('reauth-passkey-choices')
    const namedCredential = choices.getByRole('button', { name: target.name, exact: true })
    await expect(namedCredential).toBeVisible()
    await namedCredential.focus()
    await expect(namedCredential).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(item).toBeVisible()
  })
})
