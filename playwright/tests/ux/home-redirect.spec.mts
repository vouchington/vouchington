import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe('Home Page Redirect', () => {
  test.use({ storageState: AUTH_STATE })

  test(
    'authenticated user is redirected from / to /feed/news',
    { tag: '@smoke' },
    async ({ page }) => {
      await navigateTo(page, '/')

      await expect(page).toHaveURL(/\/feed\/news/)
      await expect(page.getByTestId('feed-page-heading')).toBeVisible()
    },
  )

  test('authenticated user clicking navbar logo navigates from /topics to /feed/news', async ({
    page,
  }) => {
    await navigateTo(page, '/topics')

    const navbarLogo = page.getByTestId('navbar-logo')
    await expect(navbarLogo).toBeEnabled()
    await navbarLogo.click()

    await expect(page).toHaveURL(/\/feed\/news/)
    await expect(page.getByTestId('feed-page-heading')).toBeVisible()
  })

  test('signed-out user sees the landing page and CTA navigates to login', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/')

    await expect(page).not.toHaveURL(/\/feed/)
    await expect(page.getByTestId('landing-hero-heading')).toBeVisible()
    await expect(page.getByTestId('landing-hero-description')).toBeVisible()

    const getStartedCta = page.getByTestId('home-page-cta-get-started')
    await expect(getStartedCta).toBeEnabled()
    await getStartedCta.click()
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByTestId('login-form-heading')).toBeVisible()
  })

  test('signed-out landing page shows discovery sections and navigates to communities', async ({
    page,
  }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/')

    await expect(page.getByRole('heading', { level: 2, name: /top communities/i })).toBeVisible()
    await expect(
      page.getByRole('heading', { level: 2, name: /top referral programs/i }),
    ).toBeVisible()

    await expect(
      page.getByTestId('top-communities').or(page.getByTestId('top-communities-empty')),
    ).toBeVisible()
    await expect(
      page.getByTestId('top-referral-programs').or(page.getByTestId('top-referral-programs-empty')),
    ).toBeVisible()

    const topCommunities = page.getByTestId('top-communities')
    await expect(topCommunities).toBeVisible()

    const browseAllLink = topCommunities.getByRole('link', { name: /browse all communities/i })
    await expect(browseAllLink).toBeEnabled()
    await browseAllLink.click()
    await expect(page).toHaveURL(/\/communities$/)
    await expect(page.getByTestId('communities-page-heading')).toBeVisible()
  })
})
