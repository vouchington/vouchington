import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, randomSuffix } from 'vouchington-tooling/playwright'
import { createTestPost } from '../../../backend/test-helpers/entities/create-test-entities.mts'

test.describe('user-owned profile collections', () => {
  test('profile posts collection shows real user activity', async ({ page }) => {
    const user = await withCleanUser(page)
    const title = `Profile owned discussion ${randomSuffix()}`
    await createTestPost({ user, title, post_type: 'discussion' })
    await navigateTo(page, `/user/${user.username}/posts`)
    await expect(page.locator('main').getByRole('link', { name: title, exact: true })).toBeVisible()
    await page.locator('main').getByRole('link', { name: title, exact: true }).click()
    await expect(page.getByTestId('post-detail-heading')).toHaveText(title)
  })

  test('profile member communities collection shows isolated empty state', async ({ page }) => {
    const user = await withCleanUser(page)
    await navigateTo(page, `/user/${user.username}/communities/member`)
    await expect(page.getByTestId('empty-state-title')).toHaveText('No member communities')
  })

  test('profile recently viewed feeds collection shows isolated empty state', async ({ page }) => {
    const user = await withCleanUser(page)
    await navigateTo(page, `/user/${user.username}/rss-feeds/viewed`)
    await expect(page.getByTestId('empty-state-title')).toHaveText('No recently viewed feeds')
  })
})
