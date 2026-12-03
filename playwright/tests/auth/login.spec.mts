import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { randomUUID } from 'node:crypto'
import { insertEmailAddressLoginToken } from '../../../backend/test-helpers/entities/email-addresses.mts'
import { createLoginToken } from '../../../backend/services/users/login-token.mts'
import { loginAsTestUser } from '../../helpers/auth.mts'
import { installTurnstileStub } from 'vouchington-tooling/playwright'
import type { getConfiguredOAuthProviders } from '../../../backend/services/oauth-accounts/configuration.mts'
import type { getOAuthAuthorizationBrokerCapabilities } from '../../../backend/services/oauth/broker-config.mts'

type OAuthProvidersResponse = {
  providers: ReturnType<typeof getConfiguredOAuthProviders>
  broker_capabilities: ReturnType<typeof getOAuthAuthorizationBrokerCapabilities>
}

test.describe('Login Page', () => {
  test.use({
    allowErrorToasts: 'One test asserts the disposable-email error toast',
  })

  test('should render login form', async ({ page }) => {
    await navigateTo(page, '/login')

    const loginForm = page.getByTestId('login-form')
    await expect(loginForm.getByTestId('login-email-input')).toBeVisible()
    await expect(page.getByTestId('login-turnstile-container')).toBeVisible()
    await expect(page.getByTestId('login-continue-with-email-button')).toBeVisible()
    await expect(page.getByTestId('login-email-input')).toBeFocused()
  })

  test('renders Turnstile on every uncached /login load', async ({ page }) => {
    await installTurnstileStub(page)

    for (let index = 0; index < 3; index += 1) {
      const response = await page.goto('/login', { waitUntil: 'domcontentloaded' })

      expect(response?.status()).toBe(200)
      expect(response?.headers()['x-voucha-cache']).toBe('BYPASS')
      expect(response?.headers()['cache-control'] ?? '').not.toContain('s-maxage')
      await expect(page.getByTestId('login-turnstile-container')).toBeVisible()
      await expect(page.getByTestId('login-continue-with-email-button')).toBeEnabled()
    }
  })

  test('should login with test user credentials', async ({ page }) => {
    await loginAsTestUser(page)

    // Navigate to a lightweight authenticated page to verify the session is usable.
    await navigateTo(page, '/my/preferences')
    await expect(page).toHaveURL(/\/my\/preferences/)

    // Cookies should be set
    const cookies = await page.context().cookies()
    const deviceToken = cookies.find(c => c.name === 'dt')
    const sessionToken = cookies.find(c => c.name === 'st')

    expect(deviceToken).toBeDefined()
    expect(sessionToken).toBeDefined()
  })

  test('should redirect to home if already logged in', async ({ page }) => {
    await loginAsTestUser(page)

    // Try to visit login page again
    await navigateTo(page, '/login')

    // Should redirect to feed
    await expect(page).toHaveURL(/\/feed\/news/)
  })

  test('should transition to code step after submitting email', async ({ page }) => {
    await page.route('**/api/v1/auth/email-address/tokens', route =>
      route.fulfill({ status: 200, body: '{}' }),
    )

    await navigateTo(page, '/login')

    await page.getByTestId('login-email-input').fill('tests+user@voucha.ai')
    const submitButton = page.getByTestId('login-continue-with-email-button')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()

    const codeStep = page.getByTestId('login-code-panel').getByTestId('login-code-step')
    await expect(codeStep.getByTestId('login-verification-code-input')).toBeVisible()
    await expect(page.getByTestId('login-code-submit-button')).toBeVisible()
    await expect(page.getByTestId('login-code-back-button')).toBeVisible()
    await expect(page.getByTestId('login-verification-code-input')).toBeFocused()

    // OAuth buttons should be hidden during code entry step
    await expect(
      page.getByTestId('oauth-login-button').getByTestId('oauth-provider-button-facebook'),
    ).toBeHidden()
  })

  test('should log in through the UI with a backend-generated email token', async ({ page }) => {
    const emailAddress = `tests+otp-ui-${Date.now()}-${randomUUID()}@voucha.ai`
    const staleToken = createLoginToken()
    const token = createLoginToken()
    expect(token).toMatch(/^[A-Z2-7]{10}$/)
    await insertEmailAddressLoginToken(emailAddress, staleToken, true)
    await insertEmailAddressLoginToken(emailAddress, token)

    await page.route('**/api/v1/auth/email-address/tokens', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ email_address: emailAddress }),
      }),
    )

    await navigateTo(page, '/login')

    const emailInput = page.getByTestId('login-email-input')
    await emailInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await emailInput.pressSequentially(emailAddress)
    const emailSubmitButton = page.getByTestId('login-continue-with-email-button')
    await expect(emailSubmitButton).toBeEnabled()
    await emailSubmitButton.click()

    const otpInput = page.getByTestId('login-verification-code-input')
    await expect(otpInput).toBeVisible()
    await otpInput.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await otpInput.pressSequentially(token)
    await page.getByTestId('login-code-submit-button').click()

    await expect(page).toHaveURL(/\/feed\/news/)

    const cookies = await page.context().cookies()
    expect(cookies.find(c => c.name === 'dt')?.value).toBeTruthy()
    expect(cookies.find(c => c.name === 'st')?.value).toBeTruthy()
  })

  test('should show error toast when disposable email is rejected', async ({ page }) => {
    await page.route('**/api/v1/auth/email-address/tokens', route =>
      route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({
          message:
            'Please use a permanent email address. Disposable email providers are not supported.',
        }),
      }),
    )

    await navigateTo(page, '/login')

    await page.getByTestId('login-email-input').pressSequentially('user@mailinator.com')
    const submitButton = page.getByTestId('login-continue-with-email-button')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()

    await expect(page.locator('[data-sonner-toast]')).toContainText('permanent email')
  })

  test('should go back to email step from code step', async ({ page }) => {
    await page.route('**/api/v1/auth/email-address/tokens', route =>
      route.fulfill({ status: 200, body: '{}' }),
    )

    await navigateTo(page, '/login')
    await page.getByTestId('login-email-input').fill('tests+user@voucha.ai')
    const submitButton = page.getByTestId('login-continue-with-email-button')
    await expect(submitButton).toBeEnabled()
    await submitButton.click()
    await expect(page.getByTestId('login-verification-code-input')).toBeVisible()

    await page.getByTestId('login-code-back-button').click()

    await expect(page.getByTestId('login-email-input')).toBeVisible()
    await expect(page.getByTestId('login-continue-with-email-button')).toBeVisible()
    await expect(page.getByTestId('login-verification-code-input')).toBeHidden()
    await expect(page.getByTestId('login-code-submit-button')).toBeHidden()
    await expect(page.getByTestId('login-email-input')).toBeFocused()
  })

  test('requires deliberate submit for an email login link from query params', async ({ page }) => {
    let loginRequestCount = 0
    let deliberateSubmitStarted = false
    let resolveLoginRequest!: () => void
    const loginRequestStarted = new Promise<void>(resolve => {
      resolveLoginRequest = resolve
    })

    await page.route('**/api/v1/auth/email-address/login', async route => {
      expect(deliberateSubmitStarted).toBe(true)
      loginRequestCount += 1
      expect(route.request().postDataJSON()).toMatchObject({
        email_address: 'tests+user@voucha.ai',
        token: 'ABCDEFG234',
      })

      resolveLoginRequest()

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: { id: 'test-user' } }),
      })
    })

    await installTurnstileStub(page)
    // ast-grep-ignore: playwright-no-query-string-navigation -- emailed login link (/login?emailAddress=...&otp=...) is the deep-link feature under test
    await navigateTo(page, '/login?emailAddress=tests%2Buser%40voucha.ai&otp=abcdefg234')

    await expect(page.getByTestId('login-verification-code-input')).toBeVisible()
    await expect(
      page.getByTestId('oauth-login-button').getByTestId('oauth-provider-button-facebook'),
    ).toBeHidden()
    await expect(page.getByTestId('login-verification-code-input')).toHaveValue('ABCDEFG234')
    await expect(page).toHaveURL('/login')
    expect(loginRequestCount).toBe(0)
    deliberateSubmitStarted = true
    await page.getByTestId('login-code-submit-button').click()

    await loginRequestStarted
    expect(loginRequestCount).toBe(1)

    await expect(page).toHaveURL('/')
  })

  test('shows Facebook login only when the public provider configuration enables it', async ({
    page,
  }) => {
    const providersResponse = page.waitForResponse(
      response => new URL(response.url()).pathname === '/api/v1/auth/oauth/providers',
    )
    await navigateTo(page, '/login')

    const configuration: OAuthProvidersResponse = await (await providersResponse).json()
    const hasRuntimeAppId = await page.evaluate(() => {
      const browserWindow = window as Window & {
        __VOUCHA_PUBLIC_CONFIG__?: { facebookAppId?: string }
      }
      return Boolean(browserWindow['__VOUCHA_PUBLIC_CONFIG__']?.facebookAppId)
    })
    const hasPublicFacebookConfiguration = [
      hasRuntimeAppId,
      configuration.broker_capabilities.facebook?.modes.web,
    ].includes(true)
    const expectedVisible = [
      configuration.providers.includes('facebook'),
      hasPublicFacebookConfiguration,
    ].every(Boolean)

    await expect(
      page.getByTestId('oauth-login-button').getByTestId('oauth-provider-button-facebook'),
    ).toBeVisible({ visible: expectedVisible })
  })

  test('should logout and clear cookies', async ({ page }) => {
    // Login first and navigate to a lightweight authenticated page to verify the session.
    await loginAsTestUser(page)
    await navigateTo(page, '/my/preferences')
    await expect(page).toHaveURL(/\/my\/preferences/)

    // Verify cookies are set before logout
    const cookiesBeforeLogout = await page.context().cookies()
    const dtBefore = cookiesBeforeLogout.find(c => c.name === 'dt')
    const stBefore = cookiesBeforeLogout.find(c => c.name === 'st')
    expect(dtBefore).toBeDefined()
    expect(stBefore).toBeDefined()
    expect(dtBefore?.value).toBeTruthy()
    expect(stBefore?.value).toBeTruthy()

    // Sign out through the profile menu — logout reloads /my/preferences, which redirects to /login.
    await waitForBelowFoldHydration(page)
    await page.getByTestId('navbar-profile-menu-button').click()
    await expect(page.getByTestId('profile-menu-signout')).toBeVisible()
    await page.getByTestId('profile-menu-signout').click()

    // Should redirect to login page
    await expect(page).toHaveURL('/login')
    await expect(page.getByTestId('login-form')).toBeVisible()

    // The logout API clears the authenticated session. The CF Worker then issues a
    // fresh anonymous session on the next navigation, so st will exist but with a
    // different value (anonymous, not authenticated).
    const cookiesAfterLogout = await page.context().cookies()
    const stAfter = cookiesAfterLogout.find(c => c.name === 'st')
    expect(stAfter).toBeDefined()
    expect(stAfter?.value).toBeTruthy()
    expect(stAfter?.value).not.toBe(stBefore?.value)
  })
})
