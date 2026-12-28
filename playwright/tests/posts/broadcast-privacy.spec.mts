import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsAdmin } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'

async function logout(page: import('../../helpers/test.mts').Page) {
  await page.evaluate(async () => {
    await fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' })
  })
}

async function approvePostClearance(page: import('../../helpers/test.mts').Page, idOrSlug: string) {
  const ok = await page.evaluate(async (slug: string) => {
    const res = await fetch(`/api/v1/posts/${slug}/clearances`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'approved', reason_code: 'playwright_staff_approved' }),
      credentials: 'same-origin',
    })
    return res.ok
  }, idOrSlug)
  expect(ok).toBe(true)
}

test.describe('Post Broadcast & Privacy', () => {
  // These tests log out mid-test, which revokes the session server-side. Use a
  // per-test isolated login (fresh device id) instead of the shared AUTH_STATE
  // so one test's logout cannot break others sharing the captured session.
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page)
  })

  test('post form shows audience controls and reveals visibility for restricted audiences', async ({
    page,
  }) => {
    await navigateTo(page, '/discussions/create')

    await page.getByTestId('post-form-advanced-toggle').click()

    await expect(page.getByTestId('post-form-audience-label')).toBeVisible()
    await expect(page.getByTestId('post-form-anonymous-checkbox')).toBeVisible()
    await expect(page.getByTestId('post-form-visibility-label')).toHaveCount(0)

    await page.getByTestId('post-form-audience-trigger').press(' ')
    await page.getByTestId('post-form-audience-users').click()
    await expect(page.getByTestId('post-form-visibility-label')).toBeVisible()
  })

  test('followers-private posts are noindexed and hidden from logged-out users', async ({
    page,
  }) => {
    await navigateTo(page, '/discussions/create')

    const titleInput = page.getByTestId('post-form-title-input')
    await titleInput.pressSequentially(`Broadcast Test ${randomSuffix()}`)

    const contentInput = page.getByTestId('post-form-content-textarea')
    await contentInput.pressSequentially('Test broadcast privacy settings')

    await page.getByTestId('post-form-advanced-toggle').click()

    await page.getByTestId('post-form-audience-trigger').press(' ')
    await page.getByTestId('post-form-audience-followers').click()

    await expect(page.getByTestId('post-form-visibility-label')).toBeVisible()

    await page.getByTestId('post-form-visibility-trigger').press(' ')
    await page.getByTestId('post-form-visibility-private').click()

    // Submit (use type=submit to distinguish from nav buttons)
    await page.locator('button[type="submit"]').click()

    await page.waitForURL(/\/discussion\//)

    await approvePostClearance(page, page.url().split('/').pop()!)

    await expect(page.getByTestId('post-detail-broadcast-badge')).toContainText('Followers')
    await expect(page.getByTestId('post-detail-badge-private')).toBeVisible()
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i)

    await logout(page)
    await reloadPage(page)

    await expect(page.getByTestId('status-page-title')).toContainText('Page not found')
  })

  test('a rename from an older editor keeps the newer private audience', async ({
    page,
    context,
  }) => {
    const slug = `walk-${randomSuffix()}`
    const id = await insertTestPost({
      slug,
      title: 'Walking routes',
      markdown: 'An afternoon walk near the docks.',
      postType: 'discussion',
      createdById: '019f0000-0000-7000-8000-000000000000',
    })
    const older = await context.newPage()
    for (const editor of [older, page]) {
      await navigateTo(editor, `/discussion/${slug}/edit`)
      await expect(editor.getByTestId('post-form-title-input')).toHaveValue('Walking routes')
    }
    await page.getByTestId('post-form-advanced-toggle').click()
    await page.getByTestId('post-form-audience-trigger').press(' ')
    await page.getByTestId('post-form-audience-followers').click()
    await page.getByTestId('post-form-visibility-trigger').press(' ')
    await page.getByTestId('post-form-visibility-private').click()
    await page.getByTestId('post-form-submit').click()
    await expect(page.getByTestId('post-detail-heading')).toBeVisible()
    await older.getByTestId('post-form-title-input').fill('Evening routes')
    await older.getByTestId('post-form-submit').click()
    await expect(older.getByTestId('post-detail-heading')).toContainText('Evening routes')
    await approvePostClearance(older, id)
    await logout(older)
    await reloadPage(older)
    await expect(older.getByTestId('status-page-title')).toContainText('Page not found')
  })

  test('anonymous posts hide authors after logout', async ({ page }) => {
    await navigateTo(page, '/discussions/create')

    await page
      .getByTestId('post-form-title-input')
      .pressSequentially(`Anonymous Test ${randomSuffix()}`)
    await page.getByTestId('post-form-content-textarea').pressSequentially('Anonymous post content')
    await page.getByTestId('post-form-advanced-toggle').click()
    await page.getByTestId('post-form-anonymous-checkbox').click()
    await page.locator('button[type="submit"]').click()

    await page.waitForURL(/\/discussion\//)

    await approvePostClearance(page, page.url().split('/').pop()!)

    await expect(page.getByTestId('post-detail-byline')).toContainText('Posted by tests')

    await logout(page)
    await reloadPage(page)

    await expect(page.getByTestId('post-detail-byline')).toContainText('Posted by Anonymous')
  })

  test('users-public posts are noindexed but remain visible by URL after logout', async ({
    page,
  }) => {
    await navigateTo(page, '/discussions/create')

    const title = `Users Public ${randomSuffix()}`
    await page.getByTestId('post-form-title-input').pressSequentially(title)
    await page.getByTestId('post-form-content-textarea').pressSequentially('Users public content')
    await page.getByTestId('post-form-advanced-toggle').click()
    await page.getByTestId('post-form-audience-trigger').press(' ')
    await page.getByTestId('post-form-audience-users').click()
    await page.locator('button[type="submit"]').click()

    await page.waitForURL(/\/discussion\//)

    await approvePostClearance(page, page.url().split('/').pop()!)

    await expect(page.getByTestId('post-detail-broadcast-badge')).toContainText('Signed In')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i)

    await logout(page)
    await reloadPage(page)

    await expect(page.getByTestId('navbar-signin-link')).toBeVisible()
    await expect(page.locator('body')).toContainText(title)
  })

  test('users-private posts are noindexed and hidden from logged-out users', async ({ page }) => {
    await navigateTo(page, '/discussions/create')

    await page
      .getByTestId('post-form-title-input')
      .pressSequentially(`Users Private ${randomSuffix()}`)
    await page.getByTestId('post-form-content-textarea').pressSequentially('Users private content')
    await page.getByTestId('post-form-advanced-toggle').click()
    await page.getByTestId('post-form-audience-trigger').press(' ')
    await page.getByTestId('post-form-audience-users').click()

    await page.getByTestId('post-form-visibility-trigger').press(' ')
    await page.getByTestId('post-form-visibility-private').click()
    await page.locator('button[type="submit"]').click()

    await page.waitForURL(/\/discussion\//)

    await approvePostClearance(page, page.url().split('/').pop()!)

    await expect(page.getByTestId('post-detail-broadcast-badge')).toContainText('Signed In')
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/i)

    await logout(page)
    await reloadPage(page)

    await expect(page.getByTestId('status-page-title')).toContainText('Page not found')
  })
})
