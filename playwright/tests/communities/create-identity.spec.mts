import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
} from '../../../backend/test-helpers/index.mts'

let userId: string

test.beforeEach(async () => {
  const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { noUsername: true })
  if (!user) throw new Error('Failed to create test user')
  userId = user.id
})

test.describe('communities/create — IDENTITY_REQUIRED gate', () => {
  test('shows username dialog instead of error banner when creating a community without a username', async ({
    page,
  }) => {
    await loginAsUser(page, userId)
    await navigateTo(page, '/communities/create')

    const suffix = randomSuffix()
    await page
      .getByTestId('create-community-name-input')
      .pressSequentially(`Identity Test Community ${suffix}`)

    // Submit — should trigger the IDENTITY_REQUIRED 403 before creating a community
    const submitButton = page.getByTestId('create-community-submit-button')
    await expect(submitButton).toBeEnabled()
    const identityResponsePromise = page.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/v1/communities',
    )
    await submitButton.click()
    expect((await identityResponsePromise).status()).toBe(403)

    // Dialog should appear instead of an error banner, and the button must not stay on "Creating..."
    await expect(page.getByTestId('username-required-dialog')).toBeVisible()
    await expect(submitButton).toBeEnabled()
    await expect(submitButton).not.toContainText(/creating/i)

    // Enter a username and confirm
    const username = `comm-identity-${suffix}`
    await page.getByTestId('username-required-dialog-input').pressSequentially(username)
    await page.getByTestId('username-required-dialog-submit').click()

    // Should navigate to the new community detail page
    await page.waitForURL(/\/communities\//)
    await expect(page.getByTestId('community-header-name')).toContainText(
      `Identity Test Community ${suffix}`,
    )
  })

  test('dismissing the username dialog leaves the Create Community button enabled and not Creating', async ({
    page,
  }) => {
    await loginAsUser(page, userId)
    await navigateTo(page, '/communities/create')

    const suffix = randomSuffix()
    await page
      .getByTestId('create-community-name-input')
      .pressSequentially(`Cancel Dialog Test ${suffix}`)

    const submitButton = page.getByTestId('create-community-submit-button')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()
    await expect(page.getByTestId('username-required-dialog')).toBeVisible()
    await expect(submitButton).toBeEnabled()
    await expect(submitButton).not.toContainText(/creating/i)

    // Dismiss the dialog
    await page.getByTestId('username-required-dialog-cancel').click()

    // Create Community button must stay enabled and not stuck on "Creating..."
    await expect(submitButton).toBeEnabled()
    await expect(submitButton).not.toContainText(/creating/i)
  })
})
