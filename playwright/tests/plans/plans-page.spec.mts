import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'

test.describe('Plans page', () => {
  test.beforeEach(async ({ page }) => {
    await setFeatureFlags(page, { memberships: true, membershipStripeBilling: true })
  })

  test('switches billing intervals, verifies comparison table and breadcrumbs, and routes Get Started to login', async ({
    page,
  }) => {
    await navigateTo(page, '/plans')

    await expect(page.getByTestId('plans-page-heading')).toBeVisible()
    await expect(page.locator('nav[aria-label="breadcrumb"]')).toHaveCount(0)
    await expect(page.getByTestId('breadcrumb-link-home')).toHaveCount(0)
    await expect(page.getByTestId('breadcrumb-current-plans')).toHaveCount(0)

    await expect(page.getByTestId('plan-comparison-heading')).toBeVisible()
    await expect(page.getByTestId('plan-comparison-table')).toBeVisible()
    await expect(page.getByTestId('plan-comparison-column-free')).toBeVisible()
    await expect(page.getByTestId('plan-comparison-column-plus')).toBeVisible()
    await expect(page.getByTestId('plan-comparison-column-pro')).toBeVisible()

    const catalogRows = page.getByTestId('plan-comparison-row')
    await expect(catalogRows.filter({ hasText: 'Contribution capacity' })).toContainText('More')
    await expect(catalogRows.filter({ hasText: 'Automatic post topics' })).toContainText('Most')

    await page.getByTestId('plan-billing-yearly-button').click()
    await expect(page.getByText(/\$50(?:\.00)?\/yr/)).toBeVisible()
    await expect(page.getByText(/Save/).first()).toBeVisible()

    await page.getByTestId('plan-billing-monthly-button').click()
    await expect(page.getByText(/\$5(?:\.00)?\/mo/)).toBeVisible()

    const freeGetStartedLink = page.getByTestId('free-plan-get-started-link')
    await expect(freeGetStartedLink).toHaveAttribute('href', '/login')
    await freeGetStartedLink.click()
    await expect(page).toHaveURL(/\/login$/)
  })

  test('expands and collapses FAQ answers', async ({ page }) => {
    await navigateTo(page, '/plans')

    await expect(page.getByTestId('plan-faq-heading')).toBeVisible()

    const firstFaqItem = page.locator('section[aria-labelledby="faq-heading"] details').first()
    const firstFaqSummary = firstFaqItem.locator('summary')
    const firstFaqAnswer = firstFaqItem.locator('p')

    await expect(firstFaqItem).not.toHaveAttribute('open', '')
    await expect(firstFaqAnswer).toBeHidden()

    await firstFaqSummary.click()
    await expect(firstFaqItem).toHaveAttribute('open', '')
    await expect(firstFaqAnswer).toBeVisible()

    await firstFaqSummary.click()
    await expect(firstFaqItem).not.toHaveAttribute('open', '')
    await expect(firstFaqAnswer).toBeHidden()
  })
})
