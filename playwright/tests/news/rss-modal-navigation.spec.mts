import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import {
  createTestStoryMembers,
  setTestStoryMemberTitle,
} from '../../../backend/test-helpers/entities/story-member-pages.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { searchNews } from '../../helpers/search-news.mts'
import { expect, test } from '../../helpers/test.mts'

test.use({ allowErrorToasts: 'The intercepted navigation reports a load failure.' })

test('failed RSS navigation keeps the article open and close works offline', async ({ page }) => {
  await navigateTo(page, '/news')
  await page.getByTestId('news-item-show-more-link').first().click()
  const dialog = page.getByTestId('rss-feed-item-modal')
  await expect(dialog).toBeVisible()
  const original = page.url()
  await page.route('**/api/v1/rss-feed-items/*', route => route.abort('aborted'))
  await dialog.getByTestId('rss-feed-item-modal-next-button').click()
  await expect(dialog.getByRole('alert')).toHaveText('An error occurred. Please try again.')
  await expect(page).toHaveURL(original)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page).not.toHaveURL(/rss_item=/)
  await page.unroute('**/api/v1/rss-feed-items/*')
  // Other tests add news, so the first article can differ by now.
  const item = requireTestValue(new URL(original).searchParams.get('rss_item'), 'No open article')
  await page.locator(`[data-pw="news-item-show-more-link"][href*="${item}"]`).click()
  await expect(page).toHaveURL(original)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
})

test('hiding an article leaves a way on when the next one fails to load', async ({ page }) => {
  const reader = await createTestUser()
  await loginAsUser(page, reader.id)
  await navigateTo(page, '/news')
  await searchNews(page, '#doctor-of-credit-news')
  const cards = page.getByTestId('news-item-card').filter({ visible: true })
  await expect(cards.nth(2)).toBeVisible()
  await cards.nth(1).getByTestId('news-item-show-more-link').click()
  const dialog = page.getByTestId('rss-feed-item-modal')
  await expect(dialog).toBeVisible()
  const hidden = page.url()

  await page.route('**/api/v1/rss-feed-items/*', route => route.abort('aborted'))
  await dialog.getByTestId('hide-button').click()
  await expect(dialog.getByRole('alert')).toHaveText('An error occurred. Please try again.')
  await expect(page).toHaveURL(hidden)
  const previous = dialog.getByTestId('rss-feed-item-modal-previous-button')
  const next = dialog.getByTestId('rss-feed-item-modal-next-button')
  await expect(previous).toBeEnabled()
  await expect(next).toBeEnabled()

  await page.unroute('**/api/v1/rss-feed-items/*')
  await next.click()
  await expect(page).not.toHaveURL(hidden)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
})

test("hiding an expanded story's main article keeps both neighbors reachable", async ({ page }) => {
  const title = `Story hide browser ${randomSuffix()}`
  const seed = async (count: number) => {
    const { itemIds } = await createTestStoryMembers(count)
    await setTestStoryMemberTitle(itemIds[0]!, title)
    return itemIds[0]!
  }
  // Newest first, so the story is listed between the two single articles.
  const older = await seed(1)
  await seed(3)
  const newer = await seed(1)
  const reader = await createTestUser()
  await loginAsUser(page, reader.id)
  await navigateTo(page, '/news')
  await searchNews(page, title)
  const story = page
    .getByTestId('news-item-cluster')
    .filter({ has: page.getByTestId('news-item-cluster-related-toggle') })
  await story.getByTestId('news-item-cluster-related-toggle').click()
  await expect(story.getByTestId('news-item-cluster-related-panel')).toBeVisible()
  await story.getByTestId('news-item-show-more-link').first().click()
  const dialog = page.getByTestId('rss-feed-item-modal')
  await expect(dialog).toBeVisible()
  const main = page.url()

  await dialog.getByTestId('hide-button').click()
  await expect(page).not.toHaveURL(main)
  const previous = dialog.getByTestId('rss-feed-item-modal-previous-button')
  const next = dialog.getByTestId('rss-feed-item-modal-next-button')
  await expect(previous).toBeEnabled()
  await expect(next).toBeEnabled()
  await next.click()
  await expect(page).toHaveURL(new RegExp(`rss_item=${older}`))
  await previous.click()
  await expect(page).toHaveURL(new RegExp(`rss_item=${newer}`))
})
