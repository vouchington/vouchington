import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { SEEDED_IDS } from '../../../integration-tests/web/helpers/constants.mts'
import { insertEmailAddressLoginToken } from '../../../backend/test-helpers/entities/email-addresses.mts'
import { createLoginToken } from '../../../backend/services/users/login-token.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { expect, test } from '../../helpers/test.mts'

test.describe('Signed-out to signed-in caching', () => {
  test('signs in from a signed-out cached discussion page and shows personalized controls without stale HTML', async ({
    page,
    context,
  }) => {
    const emailAddress = `tests+cache-signin-${randomSuffix()}@voucha.ai`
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
    const signedOutDocumentPromise = page.waitForResponse(
      response =>
        response.request().resourceType() === 'document' &&
        response.url().includes(`/discussion/${SEEDED_IDS.discussion}`),
    )
    await navigateTo(page, `/discussion/${SEEDED_IDS.discussion}`)
    const signedOutDocument = await signedOutDocumentPromise
    expect(signedOutDocument.status()).toBe(200)
    expect(signedOutDocument.headers()['x-voucha-cache']).toBe('DISPATCHED')

    await expect(page.getByTestId('navbar-signin-link')).toBeVisible()
    const voteSignInLink = page.getByTestId('score-vote-sign-in')
    await expect(voteSignInLink).toBeVisible()
    await expect(voteSignInLink).toBeEnabled()
    await expect(page.getByTestId('navbar-profile-menu-button')).toHaveCount(0)
    await expect(page.getByTestId('post-save-button')).toHaveCount(0)
    await expect(page.getByTestId('hide-button')).toHaveCount(0)

    await voteSignInLink.click()

    await expect(page).toHaveURL(/\/login\?.*next=/)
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
    const loginResponse = await loginResponsePromise
    expect(loginResponse.status()).toBe(200)

    await expect(page).toHaveURL(new RegExp(`/discussion/${SEEDED_IDS.discussion}`))

    await expect(page.getByTestId('navbar-profile-menu-button')).toBeVisible()
    await expect(page.getByTestId('navbar-signin-link')).toHaveCount(0)
    await expect(page.getByTestId('score-vote-sign-in')).toHaveCount(0)
    await expect(page.getByTestId('post-save-button')).toBeVisible()
    await expect(page.getByTestId('hide-button')).toBeVisible()

    const reloadResponse = await page.reload()
    expect(reloadResponse?.status()).toBe(200)
    expect(reloadResponse?.headers()['x-voucha-cache']).toBe('BYPASS')
    expect(reloadResponse?.headers()['cache-control']).toContain('no-store')

    await expect(page.getByTestId('navbar-profile-menu-button')).toBeVisible()
    await expect(page.getByTestId('post-save-button')).toBeVisible()
    await expect(page.getByTestId('hide-button')).toBeVisible()
    await expect(page.getByTestId('navbar-signin-link')).toHaveCount(0)
  })
})
