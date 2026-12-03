import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { createTestPost } from '../../../backend/test-helpers/entities/create-test-entities.mts'

test.describe('User owned collections', () => {
  test('profile posts tab shows seeded user discussion and opens detail', async ({ page }) => {
    const user = await withCleanUser(page)
    const title = `Profile owned discussion ${randomSuffix()}`
    await createTestPost({ user, title, post_type: 'discussion' })

    await navigateTo(page, `/user/${user.username}`)
    await page.getByTestId('user-profile-tab-posts').click()
    await page.getByTestId('user-profile-subpill-posts-all').click()
    await expect(page).toHaveURL(new RegExp(`/user/${user.username}/posts$`))

    const postLink = page.locator('main').getByRole('link', { name: title, exact: true })
    await expect(postLink).toBeVisible()
    await postLink.click()
    await expect(page.getByTestId('post-detail-heading')).toHaveText(title)
  })

  test('clean user sees empty member communities via profile tab', async ({ page }) => {
    const user = await withCleanUser(page)

    await navigateTo(page, `/user/${user.username}`)
    await page.getByTestId('user-profile-tab-communities').click()
    await expect(page).toHaveURL(`/user/${user.username}/communities/member`)
    await expect(page.getByTestId('empty-state-title')).toHaveText('No member communities')
  })

  test(
    'clean user sees empty recently viewed feeds on viewed-sources route',
    { tag: '@smoke' },
    async ({ page }) => {
      const user = await withCleanUser(page)

      await navigateTo(page, `/user/${user.username}/rss-feeds/viewed`)
      await expect(page.getByTestId('empty-state-title')).toHaveText('No recently viewed feeds')
    },
  )
})
