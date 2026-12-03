import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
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

  test('records a landing page visit and link click and shows them on the analytics dashboard', async ({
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

    const visitResponse = page.waitForResponse(
      r =>
        r.request().method() === 'POST' &&
        r.url().includes(`/api/v1/landing-pages/${landingPageId}/visits`) &&
        r.status() === 200,
    )
    await navigateTo(page, `/@tests/${slug}`)
    await visitResponse

    const link = page.getByTestId('landing-page-link').filter({ hasText: linkLabel })
    await expect(link).toBeVisible()
    await expect(link).toBeEnabled()

    const clickResponse = page.waitForResponse(
      r =>
        r.request().method() === 'POST' &&
        r.url().includes(`/api/v1/landing-pages/${landingPageId}/clicks`) &&
        r.status() === 200,
    )
    const popupPromise = page.waitForEvent('popup')
    await link.click()
    await clickResponse
    const popup = await popupPromise
    await popup.close()

    // ast-grep-ignore: playwright-no-mid-test-navigation -- owner analytics page has no UI link from the public visitor landing page
    await navigateTo(page, `/my/landing-page/${slug}/analytics`)

    const itemRow = page.getByRole('row').filter({ hasText: linkLabel })
    await expect
      .poll(async () => {
        if ((await itemRow.count()) === 0) {
          await reloadPage(page)
        }
        return itemRow.count()
      })
      .toBe(1)

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Analytics')
    await expect(itemRow).toBeVisible()
    await expect(itemRow.getByRole('cell').last()).toHaveText('1')
  })
})
