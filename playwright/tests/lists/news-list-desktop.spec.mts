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
  await checkbox.click()
  await expect(checkbox).toBeChecked()
  await navigateTo(page, `/list/${list.id}`)
  await expect(page.getByTestId('list-item')).toContainText(title)
})
