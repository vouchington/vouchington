import { createTestUser } from '../../../backend/test-helpers/index.mts'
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
  await page.route('**/news*', route => route.abort('aborted'))
  await dialog.getByTestId('rss-feed-item-modal-next-button').click()
  await expect(dialog.getByRole('alert')).toHaveText('An error occurred. Please try again.')
  await expect(page).toHaveURL(original)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page).not.toHaveURL(/rss_item=/)
  await page.unroute('**/news*')
  await page.getByTestId('news-item-show-more-link').first().click()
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

  await page.route('**/news*', route => route.abort('aborted'))
  await dialog.getByTestId('hide-button').click()
  await expect(dialog.getByRole('alert')).toHaveText('An error occurred. Please try again.')
  await expect(page).toHaveURL(hidden)
  const previous = dialog.getByTestId('rss-feed-item-modal-previous-button')
  const next = dialog.getByTestId('rss-feed-item-modal-next-button')
  await expect(previous).toBeEnabled()
  await expect(next).toBeEnabled()

  await page.unroute('**/news*')
  await next.click()
  await expect(page).not.toHaveURL(hidden)
  await expect(dialog.getByRole('alert')).toHaveCount(0)
})
