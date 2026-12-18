import { navigateTo } from '../../helpers/hydration.mts'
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
