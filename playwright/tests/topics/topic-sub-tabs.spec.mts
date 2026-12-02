import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

// Seeded topic IDs from playwright-test-data.mts
const CARD_TOPIC = {
  id: '019c64e6-f710-74cb-b36d-130af8ff1067',
}

test.describe('Topic Detail Sub-Tabs', () => {
  test('switches between posts, reviews, and data-points sub-tabs by clicking', async ({
    page,
  }) => {
    await navigateTo(page, `/card/${CARD_TOPIC.id}/posts`)
    const heading = page.getByRole('heading', { level: 1 })
    await expect(heading).toBeVisible()
    await expect(page.getByTestId('topic-detail-tab-posts')).toHaveAttribute('aria-current', 'page')

    await page.getByTestId('topic-detail-tab-reviews').click()
    await expect(page).toHaveURL(/\/card\/[^/]+\/reviews$/)
    await expect(heading).toBeVisible()
    await expect(page.getByTestId('topic-detail-tab-reviews')).toHaveAttribute(
      'aria-current',
      'page',
    )

    await page.getByTestId('topic-detail-tab-data-points').click()
    await expect(page).toHaveURL(/\/card\/[^/]+\/data-points$/)
    await expect(heading).toBeVisible()
    await expect(page.getByTestId('topic-detail-tab-data-points')).toHaveAttribute(
      'aria-current',
      'page',
    )

    await page.getByTestId('topic-detail-tab-posts').click()
    await expect(page).toHaveURL(/\/card\/[^/]+\/posts$/)
  })

  test('opens news sub-tab directly and switches to reviews by clicking', async ({ page }) => {
    await navigateTo(page, `/card/${CARD_TOPIC.id}/news`)
    await expect(page).toHaveURL(/\/card\/[^/]+\/news$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByTestId('topic-detail-tab-news')).toHaveAttribute('aria-current', 'page')

    await page.getByTestId('topic-detail-tab-reviews').click()
    await expect(page).toHaveURL(/\/card\/[^/]+\/reviews$/)
    await expect(page.getByTestId('topic-detail-tab-reviews')).toHaveAttribute(
      'aria-current',
      'page',
    )
  })
})
