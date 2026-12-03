import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestLandingPage,
  createTestLandingPageLinkItem,
  createTestUser,
} from '../../../backend/test-helpers/index.mts'

const LANDING_PAGE_TITLE = 'Playwright Admin Analytics Test'

test.describe('Admin landing page analytics', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  let username = ''
  let landingPageSlug = ''
  let linkLabel = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    username = `landing-analytics-${suffix}`
    const user = requireTestValue(
      await createTestUser({ username }),
      'Failed to create landing page analytics user',
    )
    const { landingPageId, slug } = await createTestLandingPage(user.id, LANDING_PAGE_TITLE)
    landingPageSlug = slug
    linkLabel = `Analytics Link ${suffix}`
    await createTestLandingPageLinkItem(
      landingPageId,
      linkLabel,
      `https://example.com/analytics-${suffix}`,
    )
  })

  test('admin opens a user landing page analytics dashboard from user admin and returns to the landing page', async ({
    page,
  }) => {
    await navigateTo(page, `/user/${username}/admin`)

    await expect(page.getByTestId('user-administration-title')).toBeVisible()
    await expect(page.getByTestId('admin-user-landing-page')).toBeVisible()

    const analyticsLink = page.getByTestId('admin-user-landing-page-analytics-link')
    await expect(analyticsLink).toBeVisible()
    await analyticsLink.click()

    await expect(page).toHaveURL(`/landing/${username}/${landingPageSlug}/analytics`)
    await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible()
    await expect(page.getByText('Unique Visitors (30 days)')).toBeVisible()
    await expect(page.getByText('Conversion Funnel')).toBeVisible()

    const backLink = page.getByTestId('admin-landing-analytics-back-link')
    await expect(backLink).toBeVisible()
    await backLink.click()

    await expect(page).toHaveURL(`/@${username}/${landingPageSlug}`)
    await expect(page.getByTestId('landing-page-title')).toHaveText(LANDING_PAGE_TITLE)
    await expect(page.getByTestId('landing-page-link')).toHaveText(linkLabel)
  })
})
