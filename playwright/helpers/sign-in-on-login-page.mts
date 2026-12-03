import type { Page } from '@playwright/test'
import { waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { createLoginToken } from '../../backend/services/users/login-token.mts'
import { insertEmailAddressLoginToken } from '../../backend/test-helpers/entities/email-addresses.mts'

/**
 * Completes the email OTP sign-in flow on an already-opened `/login` page so
 * `LoginForm` executes `replace(safeRedirectTo); refresh()` and returns to the
 * originating `?next=` URL.
 */
export async function signInOnLoginPage(page: Page, emailAddress: string): Promise<void> {
  const token = createLoginToken()
  await insertEmailAddressLoginToken(emailAddress, token)

  // Stub the send-token endpoint so no real email is dispatched; the token is seeded above.
  const tokensRoutePattern = '**/api/v1/auth/email-address/tokens'
  await page.route(tokensRoutePattern, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ email_address: emailAddress }),
    }),
  )

  try {
    const emailInput = page.getByTestId('login-email-input')
    await emailInput.waitFor({ state: 'visible' })
    await emailInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await emailInput.pressSequentially(emailAddress)

    const emailSubmitButton = page.getByTestId('login-continue-with-email-button')
    await emailSubmitButton.click()

    const otpInput = page.getByTestId('login-verification-code-input')
    await otpInput.waitFor({ state: 'visible' })
    await otpInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await otpInput.pressSequentially(token)

    const loginResponsePromise = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/auth/email-address/login' &&
        response.request().method() === 'POST',
    )
    await page.getByTestId('login-code-submit-button').click()
    const loginResponse = await loginResponsePromise
    if (!loginResponse.ok()) {
      throw new Error(
        `signInOnLoginPage: login failed with ${loginResponse.status()} for ${emailAddress}`,
      )
    }
  } finally {
    await page.unroute(tokensRoutePattern)
  }
}
