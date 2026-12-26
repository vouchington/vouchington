import { randomSuffix } from '@vouchington/playwright'
import { insertTestTotpAuthenticator } from '../../../backend/test-helpers/entities/totp.mts'
import { confirmAccountChangeWithEmail } from '../../helpers/account-confirmation.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { addVirtualAuthenticator } from '../../helpers/virtual-authenticator.mts'

test.describe('Multi-factor status banner', () => {
  test('turns on when the first passkey is added', async ({ page }) => {
    const user = await withCleanUser(page)
    await addVirtualAuthenticator(page)
    await navigateTo(page, '/my/identity')
    const badge = page.getByTestId('mfa-status-badge')
    await expect(badge).toHaveText('Off')

    await page.getByTestId('add-passkey-button').click()
    await page.getByTestId('passkey-name-input').pressSequentially(`First ${randomSuffix()}`)
    await page.getByTestId('create-passkey-button').click()
    await confirmAccountChangeWithEmail(page, user)

    await expect(badge).toHaveText('On')
  })

  test('turns off when the last authenticator app is removed', async ({ page }) => {
    const user = await withCleanUser(page)
    const authenticator = await insertTestTotpAuthenticator(user.id, randomSuffix())
    await navigateTo(page, '/my/identity')
    const badge = page.getByTestId('mfa-status-badge')
    await expect(badge).toHaveText('On')

    const item = page.getByTestId(`totp-authenticator-item-${authenticator.id}`)
    await item.getByTestId('totp-remove-button').click()
    await item.getByTestId('totp-remove-confirm-button').click()
    await page
      .getByTestId('mfa-reauth-dialog')
      .getByTestId('method-selector-email-verification')
      .click()
    await confirmAccountChangeWithEmail(page, user)

    await expect(badge).toHaveText('Off')
  })
})
