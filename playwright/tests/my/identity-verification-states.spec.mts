import { test, expect, type Locator, type Page } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { setUserVerificationFields } from '../../../backend/test-helpers/entities/identity-verification.mts'
import { invalidate } from '../../../backend/services/entity-cache/invalidate.mts'

/** Mock third-party Stripe verification redirect and trigger the CTA button on /my/identity-verification. */
async function triggerVerificationRedirect(
  page: Page,
  options: {
    endpointSuffix: 'checkout-sessions' | 'session-url'
    method: 'POST' | 'GET'
    button: Locator
    assertSettingsHeader?: boolean
  },
): Promise<{ ok: boolean }> {
  await page.route(`**/api/v1/my/identity-verification/${options.endpointSuffix}`, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ url: '/plans' }),
    }),
  )

  await navigateTo(page, '/my/identity-verification')

  if (options.assertSettingsHeader) {
    await expect(page.getByTestId('settings-page-header')).toBeVisible()
  }
  await expect(options.button).toBeVisible()
  await expect(options.button).toBeEnabled()

  const responsePromise = page.waitForResponse(
    response =>
      response.url().endsWith(`/api/v1/my/identity-verification/${options.endpointSuffix}`) &&
      response.request().method() === options.method,
  )
  await options.button.click()
  const response = await responsePromise
  return { ok: response.ok() }
}

test.describe('Identity verification states', () => {
  test('unverified user clicks Verify My Identity to start checkout', async ({ page }) => {
    await withCleanUser(page)

    const result = await triggerVerificationRedirect(page, {
      endpointSuffix: 'checkout-sessions',
      method: 'POST',
      button: page.getByTestId('start-verification-button'),
      assertSettingsHeader: true,
    })

    expect(result.ok).toBe(true)
    await expect(page).toHaveURL('/plans')
  })

  test('identity_pending user clicks Continue Verification to resume session', async ({ page }) => {
    const user = await withCleanUser(page)
    await setUserVerificationFields(user.id, { verificationStatus: 'identity_pending' })
    await invalidate.users(user.id)

    const result = await triggerVerificationRedirect(page, {
      endpointSuffix: 'session-url',
      method: 'GET',
      button: page.getByTestId('continue-verification-button'),
    })

    expect(result.ok).toBe(true)
    await expect(page).toHaveURL('/plans')
  })

  test('failed verification user clicks Try Again to restart checkout', async ({ page }) => {
    const user = await withCleanUser(page)
    await setUserVerificationFields(user.id, { verificationStatus: 'failed' })
    await invalidate.users(user.id)

    const result = await triggerVerificationRedirect(page, {
      endpointSuffix: 'checkout-sessions',
      method: 'POST',
      button: page.getByTestId('retry-verification-button'),
    })

    expect(result.ok).toBe(true)
    await expect(page).toHaveURL('/plans')
  })
})
