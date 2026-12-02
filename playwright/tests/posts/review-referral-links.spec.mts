import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

// Review post that rates Chase Sapphire Preferred (card topic with referral_program_id set)
const REVIEW_WITH_REFERRAL = {
  slug: 'great-travel-card',
}

test.describe('Review Referral Programs', () => {
  test('clicking review referral link opens the referral program links page', async ({ page }) => {
    await navigateTo(page, `/review/${REVIEW_WITH_REFERRAL.slug}`)

    const heading = page.getByTestId('review-referral-links-heading').first()
    await expect(heading).toBeVisible()

    const referralLink = page.locator('[data-pw^="review-referral-link-"]').first()
    await expect(referralLink).toBeVisible()
    await expect(referralLink).toContainText(/Chase Sapphire Preferred referral links/i)
    await referralLink.click()

    await expect(page).toHaveURL(/\/referral-program\/[^/]+\/referral-links$/)
    await expect(page.getByTestId('referral-links-page-heading')).toBeVisible()
  })
})
