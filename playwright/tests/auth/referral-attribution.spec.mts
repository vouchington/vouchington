import { randomUUID } from 'node:crypto'
import { test, expect } from '../../helpers/test.mts'
import { TEST_USER_USERNAME, withCleanUser } from '../../helpers/auth.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { insertEmailAddressLoginToken } from '../../../backend/test-helpers/entities/email-addresses.mts'
import { createLoginToken } from '../../../backend/services/users/login-token.mts'
import {
  navigateTo,
  randomSuffix,
  requireTestValue,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'

test.describe('Referral Attribution', () => {
  test('anonymous visitor arriving via referral link keeps session cookies and signs up through /login', async ({
    page,
    context,
  }) => {
    const referrer = requireTestValue(
      await createTestUser({ username: `pw-ref-${randomSuffix()}` }),
      'Failed to create referrer',
    )
    const emailAddress = `tests+ref-${Date.now()}-${randomUUID()}@voucha.ai`
    const token = createLoginToken()
    await insertEmailAddressLoginToken(emailAddress, token)

    await page.route('**/api/v1/auth/email-address/tokens', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ email_address: emailAddress }),
      }),
    )

    await context.clearCookies()

    // ast-grep-ignore: playwright-no-query-string-navigation -- external ?referrer= query param is the referral attribution feature under test
    await navigateTo(page, `/?referrer=${referrer.username}`)

    const cookiesBeforeSignIn = await context.cookies()
    const dt = cookiesBeforeSignIn.find(c => c.name === 'dt')
    const st = cookiesBeforeSignIn.find(c => c.name === 'st')

    expect(dt).toBeDefined()
    expect(dt?.value).toBeTruthy()
    expect(st).toBeDefined()
    expect(st?.value).toBeTruthy()
    const dtBefore = dt?.value

    const signInLink = page.getByTestId('navbar-signin-link')
    await expect(signInLink).toBeVisible()
    await expect(signInLink).toBeEnabled()
    await signInLink.click()

    await expect(page).toHaveURL(/\/login/)

    const emailInput = page.getByTestId('login-email-input')
    await expect(emailInput).toBeVisible()
    await emailInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await emailInput.pressSequentially(emailAddress)

    const emailSubmitButton = page.getByTestId('login-continue-with-email-button')
    await expect(emailSubmitButton).toBeEnabled()
    const tokenResponsePromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/auth/email-address/tokens') &&
        response.request().method() === 'POST',
    )
    await emailSubmitButton.click()
    await tokenResponsePromise

    const otpInput = page.getByTestId('login-verification-code-input')
    await expect(otpInput).toBeVisible()
    await otpInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await otpInput.pressSequentially(token)

    const codeSubmitButton = page.getByTestId('login-code-submit-button')
    await expect(codeSubmitButton).toBeEnabled()
    const loginResponsePromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/auth/email-address/login') &&
        response.request().method() === 'POST',
    )
    await codeSubmitButton.click()
    await loginResponsePromise

    await expect(page).toHaveURL(/\/feed\/news/)
    await expect(page.getByTestId('navbar-profile-menu-button')).toBeVisible()

    const cookiesAfterSignIn = await context.cookies()
    const dtAfter = cookiesAfterSignIn.find(c => c.name === 'dt')
    expect(dtAfter?.value).toBe(dtBefore)
  })
})

test.describe('Referral Attribution - Signed-in User', () => {
  test('signed-in user visiting a referral link preserves their session and opens profile settings', async ({
    page,
    context,
  }) => {
    await withCleanUser(page)

    const cookiesBeforeReferral = await context.cookies()
    const stBefore = cookiesBeforeReferral.find(c => c.name === 'st')
    expect(stBefore).toBeDefined()
    expect(stBefore?.value).toBeTruthy()

    // ast-grep-ignore: playwright-no-query-string-navigation -- external ?referrer= query param is the referral attribution feature under test
    await navigateTo(page, `/?referrer=${TEST_USER_USERNAME}`)

    const profileMenuButton = page.getByTestId('navbar-profile-menu-button')
    await expect(profileMenuButton).toBeVisible()
    await expect(profileMenuButton).toBeEnabled()

    const cookiesAfterReferral = await context.cookies()
    const stAfter = cookiesAfterReferral.find(c => c.name === 'st')
    expect(stAfter?.value).toBe(stBefore?.value)

    await profileMenuButton.click()

    const preferencesMenuItem = page.getByTestId('profile-menu-preferences')
    await expect(preferencesMenuItem).toBeVisible()
    await expect(preferencesMenuItem).toBeEnabled()
    await preferencesMenuItem.click()

    await expect(page).toHaveURL(/\/my\/preferences/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})
