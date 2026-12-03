import type { Page } from '@playwright/test'
import { navigateTo } from '../../helpers/hydration.mts'
import { randomUUID } from 'node:crypto'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import {
  createTestUserDirect,
  hardDeleteTestPost,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'

test.describe('OAuth callback smoke checks', { tag: '@smoke' }, () => {
  test.use({ storageState: AUTH_STATE })

  test('reports denied authorization from /auth/callback/github', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/github?error=access_denied')

    const callback = page.getByTestId('oauth-callback-github')
    await expect(callback.getByTestId('oauth-callback-github-loading')).toBeVisible()

    await openDeniedOAuthCallback(page)
    await expect(page.locator('html')).toHaveAttribute(
      'data-oauth-denial',
      JSON.stringify({ provider: 'github', error: 'access_denied' }),
    )
  })

  test('reports denied authorization from /auth/callback/apple', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/apple?error=access_denied')

    const callback = page.getByTestId('oauth-callback-apple')
    await expect(callback.getByTestId('oauth-callback-apple-loading')).toBeVisible()

    await openDeniedOAuthCallback(page)
    await expect(page.locator('html')).toHaveAttribute(
      'data-oauth-denial',
      JSON.stringify({ provider: 'apple', error: 'access_denied' }),
    )
  })

  test('reports denied authorization from /auth/callback/linkedin', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/linkedin?error=access_denied')

    const callback = page.getByTestId('oauth-callback-linkedin')
    await expect(callback.getByTestId('oauth-callback-linkedin-loading')).toBeVisible()

    await openDeniedOAuthCallback(page)
    await expect(page.locator('html')).toHaveAttribute(
      'data-oauth-denial',
      JSON.stringify({ provider: 'linkedin', error: 'access_denied' }),
    )
  })

  test('reports denied authorization from /auth/callback/microsoft', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/microsoft?error=access_denied')

    const callback = page.getByTestId('oauth-callback-microsoft')
    await expect(callback.getByTestId('oauth-callback-microsoft-loading')).toBeVisible()

    await openDeniedOAuthCallback(page)
    await expect(page.locator('html')).toHaveAttribute(
      'data-oauth-denial',
      JSON.stringify({ provider: 'microsoft', error: 'access_denied' }),
    )
  })

  test('reports denied authorization from /auth/callback/x', async ({ page }) => {
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth callback deep link requires provider query parameters
    await navigateTo(page, '/auth/callback/x?error=access_denied')

    const callback = page.getByTestId('oauth-callback-x')
    await expect(callback.getByTestId('oauth-callback-x-loading')).toBeVisible()

    await openDeniedOAuthCallback(page)
    await expect(page.locator('html')).toHaveAttribute(
      'data-oauth-denial',
      JSON.stringify({ provider: 'x', error: 'access_denied' }),
    )
  })

  test('covers /auth/callback/broker error without flow_id', async ({ page }) => {
    await navigateTo(page, '/auth/callback/broker')

    await expect(page).toHaveURL('/auth/callback/broker')
    const callback = page.getByTestId('oauth-broker-callback')
    await expect(callback.getByTestId('oauth-broker-callback-error')).toBeVisible()
  })

  test('covers /auth/callback/broker loading while completion is pending', async ({ page }) => {
    let pendingResponses = 0
    await page.route(
      '**/api/v1/auth/oauth/authorizations/coverage-pending/complete',
      async route => {
        await route.fulfill({ json: { status: 'pending' } })
        pendingResponses += 1
      },
    )

    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth broker callback deep link requires ?flow_id= query parameter
    await navigateTo(page, '/auth/callback/broker?flow_id=coverage-pending')

    await expect.poll(() => pendingResponses).toBeGreaterThanOrEqual(2)
    const callback = page.getByTestId('oauth-broker-callback')
    await expect(callback.getByTestId('oauth-broker-callback-loading')).toBeVisible()
    await expect(callback.getByTestId('oauth-broker-callback-error')).toBeHidden()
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
    const postId = await seedMarkdownPost(title, slug)

    try {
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
    } finally {
      await hardDeleteTestPost(postId)
    }
  })
})

async function openDeniedOAuthCallback(page: Page): Promise<void> {
  await page.evaluate(() => {
    const popup = window.open(window.location.href)
    if (!popup) throw new Error('OAuth callback popup did not open')
    window.addEventListener('message', event => {
      if (event.source !== popup || event.origin !== window.location.origin) return
      const denial = event.data as { provider?: string; error?: string }
      document.documentElement.dataset.oauthDenial = JSON.stringify({
        provider: denial.provider,
        error: denial.error,
      })
    })
  })
}

async function seedMarkdownPost(title: string, slug: string): Promise<string> {
  const author = await createTestUserDirect()
  if (!author) throw new Error('Markdown fixture author was not created')

  // Keep the post in the five newest results while other workers seed the shared database.
  return insertTestPost({
    title,
    slug,
    markdown: '**Rendered markdown** content for Playwright.',
    createdById: author.id,
    createdAt: new Date(Date.now() + 86_400_000),
  })
}
