import { randomUUID } from 'node:crypto'
import { insertEmailAddressLoginToken } from '../../../backend/test-helpers/entities/email-addresses.mts'
import { createLoginToken } from '../../../backend/services/users/login-token.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expectLockedWithFocus } from '../../helpers/locked-field.mts'
import { test, expect } from '../../helpers/test.mts'

test.describe('Emailed sign-in code', () => {
  test.use({ allowErrorToasts: 'The tests submit a wrong code, which shows an error toast' })

  test('submits a pasted code once and takes the next code without a click after a wrong one', async ({
    page,
    context,
  }) => {
    const emailAddress = `tests+paste-${randomUUID()}@voucha.ai`
    const token = createLoginToken()
    const wrongToken = createLoginToken()
    await insertEmailAddressLoginToken(emailAddress, token)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])

    await page.route('**/api/v1/auth/email-address/tokens', route =>
      route.fulfill({ status: 200, body: '{}' }),
    )
    let submittedTokens: string[] = []
    const focusChecked = Promise.withResolvers<void>()
    await page.route('**/api/v1/auth/email-address/login', async route => {
      submittedTokens = [...submittedTokens, route.request().postDataJSON().token]
      await focusChecked.promise
      await route.continue()
    })

    await navigateTo(page, '/login')
    await page.getByTestId('login-email-input').fill(emailAddress)
    const emailSubmitButton = page.getByTestId('login-continue-with-email-button')
    await expect(emailSubmitButton).toBeEnabled()
    await emailSubmitButton.click()

    const otpInput = page.getByTestId('login-verification-code-input')
    await expect(otpInput).toBeFocused()

    // Only the keyboard is used from here on, so each step needs the field to have the focus.
    await page.evaluate(text => navigator.clipboard.writeText(text), wrongToken)
    await page.keyboard.press('ControlOrMeta+V')
    await expectLockedWithFocus(otpInput)
    focusChecked.resolve()

    await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible()
    await expect(otpInput).toBeEditable()
    await expect(otpInput).toHaveValue('')
    await expect(otpInput).toBeFocused()
    expect(submittedTokens).toStrictEqual([wrongToken])

    await page.evaluate(text => navigator.clipboard.writeText(text), token)
    await page.keyboard.press('ControlOrMeta+V')

    await expect(page).toHaveURL(/\/feed\/news/)
    expect(submittedTokens).toStrictEqual([wrongToken, token])
  })

  test('moves the focus to the field when a code submitted with the button is rejected', async ({
    page,
  }) => {
    const query = new URLSearchParams({
      emailAddress: `tests+paste-${randomUUID()}@voucha.ai`,
      otp: createLoginToken(),
    })
    // ast-grep-ignore: playwright-no-query-string-navigation -- the emailed login link is the only way to a prefilled code
    await navigateTo(page, `/login?${query}`)
    const submitButton = page.getByTestId('login-code-submit-button')
    await expect(submitButton).toBeEnabled()
    await submitButton.press('Enter')

    const otpInput = page.getByTestId('login-verification-code-input')
    await expect(otpInput).toHaveValue('')
    await expect(otpInput).toBeEditable()
    await expect(otpInput).toBeFocused()
  })
})
