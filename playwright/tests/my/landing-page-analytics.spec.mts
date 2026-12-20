import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { createTestLandingPage } from '../../../backend/test-helpers/index.mts'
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

    await navigateTo(page, `/@tests/${slug}`)
    const link = page.getByTestId('landing-page-link').filter({ hasText: linkLabel })
    await expect(link).toBeVisible()
    await expect(link).toBeEnabled()

    const batchResponse = page.waitForResponse(
      r =>
        r.request().method() === 'POST' && r.url().endsWith('/api/v1/events') && r.status() === 200,
    )
    const popupPromise = page.waitForEvent('popup')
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

    // ast-grep-ignore: playwright-no-mid-test-navigation -- owner analytics page has no UI link from the public visitor landing page
    await navigateTo(page, `/my/landing-page/${slug}/analytics`)

    await expect(page.getByText('Unique Visitors (30 days)')).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: linkLabel })).toHaveCount(0)
  })
})
