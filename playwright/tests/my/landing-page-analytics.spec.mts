import { navigateTo, waitForHydrated } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import { createTestLandingPage, createTestUser } from '../../../backend/test-helpers/index.mts'
import { createTestLandingPageLinkItem } from '../../../backend/test-helpers/entities/landing-pages.mts'

// Seeded test user ID (tests@voucha.ai)
const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Landing Page Analytics', () => {
  test.use({ storageState: AUTH_STATE })

  test('redirects unauthenticated users to login', { tag: '@smoke' }, async ({ page }) => {
    const { slug } = await createTestLandingPage(
      TEST_USER_ID,
      `Playwright Analytics Auth ${randomSuffix()}`,
    )
    await page.context().clearCookies()
    await navigateTo(page, `/my/landing-page/${slug}/analytics`)
    await expect(page).toHaveURL(/\/login/)
  })

  test('accepts visits and clicks but keeps the dashboard empty with Athena off', async ({
    page,
    context,
  }) => {
    const suffix = randomSuffix()
    const { landingPageId, slug } = await createTestLandingPage(
      TEST_USER_ID,
      `Playwright Analytics ${suffix}`,
    )
    const linkLabel = `Analytics Target ${suffix}`
    await createTestLandingPageLinkItem(
      landingPageId,
      linkLabel,
      `https://analytics-target.example.test/${suffix}`,
    )

    await context.route('https://analytics-target.example.test/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<main>Analytics target</main>',
      }),
    )

    // The owner starts on their list and opens the live page from it, as a visitor would see it.
    await navigateTo(page, '/my/landing-pages')
    const row = page
      .getByTestId('landing-pages-settings-row')
      .filter({ hasText: `Playwright Analytics ${suffix}` })
    const visitorPromise = page.waitForEvent('popup')
    await row.getByTestId('landing-pages-view-live-link').click()
    const visitor = await visitorPromise
    await waitForHydrated(visitor)
    const link = visitor.getByTestId('landing-page-link').filter({ hasText: linkLabel })
    await expect(link).toBeVisible()
    await expect(link).toBeEnabled()

    const batchResponse = visitor.waitForResponse(
      r =>
        r.request().method() === 'POST' && r.url().endsWith('/api/v1/events') && r.status() === 200,
    )
    const popupPromise = visitor.waitForEvent('popup')
    await link.click()
    const response = await batchResponse
    expect(response.request().postDataJSON()).toMatchObject({
      events: [
        { type: 'page_view', page_id: landingPageId },
        { type: 'click', page_id: landingPageId },
      ],
    })
    expect(await response.json()).toStrictEqual({ accepted: 2, rejected: 0 })
    const popup = await popupPromise
    await popup.close()
    await visitor.close()

    await row.getByTestId('landing-pages-analytics-link').click()
    await expect(page).toHaveURL(new RegExp(`/my/landing-page/${slug}/analytics$`))

    await expect(page.getByText('Unique Visitors (30 days)')).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: linkLabel })).toHaveCount(0)

    // The page editor links to the same dashboard.
    await page.goBack()
    await row.getByTestId(`landing-pages-settings-page-button-${slug}`).click()
    await page.getByTestId('landing-page-editor-analytics').click()
    await expect(page.getByText('Unique Visitors (30 days)')).toBeVisible()
  })
})

test.describe('Landing Page Analytics without a membership', () => {
  test('says which membership analytics needs and links to the plans', async ({ page }) => {
    const owner = await createTestUser({ username: `pw-analytics-free-${randomSuffix()}` })
    const { slug } = await createTestLandingPage(owner.id, `Playwright Free ${randomSuffix()}`)
    await loginAsUser(page, owner.id)

    await navigateTo(page, `/my/landing-page/${slug}/analytics`)

    await expect(page.getByTestId('landing-page-analytics-membership-required')).toBeVisible()
    await page.getByTestId('landing-page-analytics-view-plans').click()
    await expect(page).toHaveURL(/\/plans$/)
  })
})
