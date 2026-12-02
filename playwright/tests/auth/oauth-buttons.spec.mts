import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

const webBroker = { modes: { web: true, native: false } }

test.describe('OAuth login buttons', () => {
  test('renders brokered providers and starts brokered OAuth authorization in a popup', async ({
    page,
    context,
  }) => {
    await page.route('**/api/v1/auth/oauth/providers', route =>
      route.fulfill({
        status: 200,
        json: {
          providers: ['facebook', 'github', 'google', 'linkedin', 'microsoft', 'x'],
          broker_capabilities: {
            facebook: webBroker,
            github: webBroker,
            google: webBroker,
            linkedin: webBroker,
            microsoft: webBroker,
            x: webBroker,
          },
        },
      }),
    )

    await page.route('**/api/v1/auth/oauth/github/authorizations', route =>
      route.fulfill({
        status: 200,
        json: {
          flow_id: 'pw-broker-flow',
          redirect_url:
            'https://github.com/login/oauth/authorize?client_id=broker-github-client&redirect_uri=https%3A%2F%2Fvoucha.ai%2Fauth%2Fcallback%2Fgithub&state=pw-broker-state',
          expires_at: new Date(Date.now() + 300_000).toISOString(),
        },
      }),
    )

    await context.route('https://github.com/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<main>Mock GitHub OAuth</main>',
      }),
    )

    await navigateTo(page, '/login')

    const loginButtons = page.getByTestId('oauth-login-button')
    const githubButton = loginButtons.getByTestId('oauth-provider-button-github')
    await expect(githubButton).toBeVisible()
    await expect(githubButton).toBeEnabled()
    await expect(githubButton.getByTestId('oauth-provider-icon')).toBeVisible()
    await expect(loginButtons.getByTestId('oauth-provider-button-x')).toBeVisible()

    const authRequestPromise = page.waitForRequest(
      r => r.method() === 'POST' && r.url().includes('/api/v1/auth/oauth/github/authorizations'),
    )
    const popupPromise = page.waitForEvent('popup')
    await githubButton.click()

    const [authRequest, popup] = await Promise.all([authRequestPromise, popupPromise])
    expect(authRequest.postDataJSON()).toStrictEqual({
      purpose: 'authenticate',
      callback_mode: 'web',
    })

    await expect(popup).toHaveURL(/^https:\/\/github\.com\/login\/oauth\/authorize\?/)
    const authorizeUrl = new URL(popup.url())
    expect(authorizeUrl.searchParams.get('client_id')).toBe('broker-github-client')
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
      'https://voucha.ai/auth/callback/github',
    )
    expect(authorizeUrl.searchParams.get('state')).toBe('pw-broker-state')
  })

  test('wraps only configured direct providers and opens the provider authorize URL in a popup', async ({
    page,
    context,
  }) => {
    await page.route('**/api/v1/auth/oauth/providers', route =>
      route.fulfill({
        status: 200,
        json: {
          providers: ['apple', 'facebook', 'github', 'google', 'linkedin', 'microsoft', 'x'],
          broker_capabilities: {},
        },
      }),
    )

    await context.route('https://github.com/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<main>Mock GitHub OAuth</main>',
      }),
    )

    await navigateTo(page, '/login')

    // The web server is configured with github and x only (playwright/config/web-public-env.mts).
    const loginButtons = page.getByTestId('oauth-login-button')

    await expect(loginButtons.getByTestId('oauth-github-login-button')).toHaveCount(1)
    await expect(loginButtons.getByTestId('oauth-x-login-button')).toHaveCount(1)
    await expect(loginButtons.getByTestId('oauth-apple-login-button')).toHaveCount(0)
    await expect(loginButtons.getByTestId('oauth-facebook-login-button')).toHaveCount(0)
    await expect(loginButtons.getByTestId('oauth-google-login-button')).toHaveCount(0)
    await expect(loginButtons.getByTestId('oauth-linkedin-login-button')).toHaveCount(0)
    await expect(loginButtons.getByTestId('oauth-microsoft-login-button')).toHaveCount(0)

    const githubButton = loginButtons
      .getByTestId('oauth-github-login-button')
      .getByTestId('oauth-provider-button-github')
    await expect(githubButton).toBeVisible()
    await expect(githubButton).toBeEnabled()

    const popupPromise = page.waitForEvent('popup')
    await githubButton.click()
    const popup = await popupPromise

    await expect(popup).toHaveURL(/^https:\/\/github\.com\/login\/oauth\/authorize\?/)
    const authorizeUrl = new URL(popup.url())
    expect(authorizeUrl.searchParams.get('client_id')).toBe('playwright-github-client-id')
    expect(authorizeUrl.searchParams.get('redirect_uri')).toMatch(/\/auth\/callback\/github$/)
    expect(authorizeUrl.searchParams.get('scope')).toBe('user:email')
    expect(authorizeUrl.searchParams.get('state')).toBeTruthy()
    await popup.close()
  })
})
