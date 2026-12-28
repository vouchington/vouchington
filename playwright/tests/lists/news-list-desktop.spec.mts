import { insertTestList } from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test('desktop readers can add a news article to a personal list', async ({ page }) => {
  const user = await withCleanUser(page)
  const list = await insertTestList({ ownerUserId: user.id, name: 'Weekend reading' })
  await navigateTo(page, '/news')
  const article = page.getByTestId('news-item-card').filter({ visible: true }).first()
  const title = await article.getByTestId('news-item-title-link').innerText()
  await article.getByTestId('news-item-show-more-link').click()
  const dialog = page.getByTestId('rss-feed-item-modal')
  await dialog.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByTestId('add-to-list-menu-item').click()
  const checkbox = page
    .getByTestId('add-to-list-checklist')
    .getByRole('checkbox', { name: list.name })
  const pendingAdd = Promise.withResolvers<void>()
  await page.route(
    `**/api/v1/lists/${list.id}/items/rss-feed-items`,
    async route => {
      await pendingAdd.promise
      await route.continue()
    },
    { times: 1 },
  )
  try {
    await checkbox.click()
    await expect(checkbox).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(checkbox).toBeVisible()
  } finally {
    pendingAdd.resolve()
  }
  await expect(checkbox).toBeChecked()
  await expect(checkbox).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(checkbox).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByTestId('navbar').getByTestId('intent-switcher-trigger').click()
  await page.getByTestId('intent-switcher-item-lists').click()
  await page.getByTestId('my-list-item').filter({ hasText: list.name }).click()
  await expect(page.getByTestId('list-item')).toContainText(title)
})
