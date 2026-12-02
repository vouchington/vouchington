import { navigateTo } from '../../helpers/hydration.mts'
import { randomUUID } from 'node:crypto'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { createTestPost } from '../../../backend/test-helpers/index.mts'

test.describe('OAuth callback smoke checks', { tag: '@smoke' }, () => {
  test.use({ storageState: AUTH_STATE })

  test('covers /auth/callback/github', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/github?error=access_denied')

    const callback = page.getByTestId('oauth-callback-github')
    await expect(callback.getByTestId('oauth-callback-github-loading')).toBeVisible()
  })

  test('covers /auth/callback/apple', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/apple?error=access_denied')

    const callback = page.getByTestId('oauth-callback-apple')
    await expect(callback.getByTestId('oauth-callback-apple-loading')).toBeVisible()
  })

  test('covers /auth/callback/linkedin', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/linkedin?error=access_denied')

    const callback = page.getByTestId('oauth-callback-linkedin')
    await expect(callback.getByTestId('oauth-callback-linkedin-loading')).toBeVisible()
  })

  test('covers /auth/callback/microsoft', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/microsoft?error=access_denied')

    const callback = page.getByTestId('oauth-callback-microsoft')
    await expect(callback.getByTestId('oauth-callback-microsoft-loading')).toBeVisible()
  })

  test('covers /auth/callback/x', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/x?error=access_denied')

    const callback = page.getByTestId('oauth-callback-x')
    await expect(callback.getByTestId('oauth-callback-x-loading')).toBeVisible()
  })

  test('covers /auth/callback/broker error without flow_id', async ({ page }) => {
    await navigateTo(page, '/auth/callback/broker')

    await expect(page).toHaveURL('/auth/callback/broker')
    const callback = page.getByTestId('oauth-broker-callback')
    await expect(callback.getByTestId('oauth-broker-callback-error')).toBeVisible()
  })

  test('covers /auth/callback/broker loading while completion is pending', async ({ page }) => {
    await page.route('**/api/v1/auth/oauth/authorizations/coverage-pending/complete', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'pending' }),
      }),
    )

    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth broker callback deep link requires ?flow_id= query parameter
    await navigateTo(page, '/auth/callback/broker?flow_id=coverage-pending')

    const callback = page.getByTestId('oauth-broker-callback')
    await expect(callback.getByTestId('oauth-broker-callback-loading')).toBeVisible()
  })
})

test.describe('Retired and diagnostic baseline routes', () => {
  test.use({ storageState: AUTH_STATE })

  test('retires hosted agent-viewer routes', { tag: '@smoke' }, async ({ page }) => {
    const missingId = randomUUID()
    const collection = await page.goto('/agents')
    expect(collection?.status()).toBe(404)

    const detail = await page.goto(`/agent/${missingId}`)
    expect(detail?.status()).toBe(404)

    const conversation = await page.goto(`/agent/${missingId}/conversation/${missingId}`)
    expect(conversation?.status()).toBe(404)
  })

  test('renders markdown posts on /test-markdown-html and opens a post detail page', async ({
    page,
  }) => {
    const uniqueSuffix = randomUUID().slice(0, 8)
    const title = `Markdown Baseline Post ${uniqueSuffix}`
    const slug = `markdown-baseline-post-${uniqueSuffix}`
    await createTestPost({
      title,
      slug,
      markdown: '**Rendered markdown** content for Playwright.',
    })
    const expectedPath = `/discussion/${slug}`

    await navigateTo(page, '/test-markdown-html')

    await expect(page.getByTestId('test-markdown-html-page-heading')).toBeVisible()

    const seededCard = page.getByTestId('card').filter({
      has: page.getByTestId('post-detail-heading').filter({ hasText: title }),
    })
    await expect(seededCard).toBeVisible()
    await expect(seededCard.getByTestId('post-detail-content').locator('strong')).toHaveText(
      'Rendered markdown',
    )

    const postLink = seededCard.getByTestId('post-detail-heading').getByRole('link')
    await expect(postLink).toHaveAttribute('href', expectedPath)
    await postLink.click()

    await expect(page).toHaveURL(expectedPath)
    await expect(page.getByTestId('post-detail-heading')).toContainText(title)
  })
})
