import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

// Review post that rates Chase Sapphire Preferred (card topic with referral_program_id set)
const REVIEW_WITH_REFERRAL = {
  slug: 'great-travel-card',
}

// Discussion post (no review_topic_ratings, should not show referral section)
const DISCUSSION_POST = {
  id: '019c64e6-f720-7001-a001-000000000001',
}

test.describe('Review Referral Programs', () => {
  test('clicking review referral link opens the referral program links page', async ({ page }) => {
    await navigateTo(page, `/review/${REVIEW_WITH_REFERRAL.slug}`)

    const heading = page.getByTestId('review-referral-links-heading').first()
    await expect(heading).toBeVisible()

    await page
      .getByRole('link', { name: /Chase Sapphire Preferred referral links/i })
      .first()
      .click()

    await expect(page).toHaveURL(/\/referral-program\/[^/]+\/referral-links$/)
    await expect(page.getByTestId('referral-links-page-heading')).toBeVisible()
  })

  test(
    'non-review post does not show referral programs section',
    { tag: '@smoke' },
    async ({ page }) => {
      await navigateTo(page, `/discussion/${DISCUSSION_POST.id}`)

      await expect(page.getByTestId('post-detail-type-badge-discussion')).toBeVisible()
      await expect(page.getByTestId('review-referral-links-heading')).toHaveCount(0)
    },
  )
})
