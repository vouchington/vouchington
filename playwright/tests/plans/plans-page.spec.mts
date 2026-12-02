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

    const plusCard = page
      .getByTestId('paid-plan-card')
      .filter({ has: page.getByTestId('subscribe-to-plus-button') })

    await page.getByTestId('plan-billing-yearly-button').click()
    await expect(plusCard.getByTestId('paid-plan-card-price')).toHaveText(/^\$50(?:\.00)?\/yr$/)
    await expect(plusCard.getByTestId('paid-plan-card-savings')).toBeVisible()

    await page.getByTestId('plan-billing-monthly-button').click()
    await expect(plusCard.getByTestId('paid-plan-card-price')).toHaveText(/^\$5(?:\.00)?\/mo$/)
    await expect(plusCard.getByTestId('paid-plan-card-savings')).toHaveCount(0)

    const freeGetStartedLink = page.getByTestId('free-plan-get-started-link')
    await expect(freeGetStartedLink).toHaveAttribute('href', '/login')
    await freeGetStartedLink.click()
    await expect(page).toHaveURL(/\/login$/)
  })

  test('expands and collapses FAQ answers', async ({ page }) => {
    await navigateTo(page, '/plans')

    await expect(page.getByTestId('plan-faq-heading')).toBeVisible()

    const firstFaqItem = page.getByTestId('plan-faq-item').first()
    const firstFaqSummary = firstFaqItem.getByTestId('plan-faq-question')
    const firstFaqAnswer = firstFaqItem.getByTestId('plan-faq-answer')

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
