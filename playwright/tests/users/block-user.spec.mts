import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { type Page, expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { createTestPost, createTestUser } from '../../../backend/test-helpers/index.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { getAsideLocator } from '../../helpers/aside-locator.mts'

function waitForBlockRequest(page: Page, method: 'PUT' | 'DELETE') {
  return page.waitForResponse(
    r =>
      r.ok() &&
      r.url().includes('/api/v1/bookmarks/user/') &&
      r.url().endsWith('/block') &&
      r.request().method() === method,
  )
}

test.describe('User block aside — toggle', () => {
  test('signed-in viewer can block and unblock another user from their profile aside', async ({
    page,
  }) => {
    await withCleanUser(page)
    const target = requireTestValue(
      await createTestUser({ username: `pw-block-target-${randomSuffix()}` }),
      'Failed to create block target user',
    )
    await navigateTo(page, `/user/${target.username}`)

    const blockButton = getAsideLocator(page, 'user-block-button')
    await expect(blockButton).toBeEnabled()
    await expect(blockButton).toContainText('Block')

    const putResponse = waitForBlockRequest(page, 'PUT')
    await blockButton.click()
    await putResponse

    await expect(blockButton).toContainText('Blocked')
    await expect(blockButton).toBeEnabled()

    const deleteResponse = waitForBlockRequest(page, 'DELETE')
    await blockButton.click()
    await deleteResponse

    await expect(blockButton).toContainText('Block')
    await expect(blockButton).toBeEnabled()
  })
})

test('blocking hides profile posts and unblocking restores them in place', async ({ page }) => {
  await withCleanUser(page)
  const user = await createTestUser({ username: `pw-posts-${randomSuffix()}` })
  const title = `Profile discussion ${randomSuffix()}`
  await createTestPost({ user, title, post_type: 'discussion' })
  await navigateTo(page, `/user/${user.username}/posts`)
  const post = page.getByTestId('post-card-root').filter({ hasText: title })
  await expect(post).toBeVisible()
  await getAsideLocator(page, 'user-block-button').click()
  await expect(page.getByRole('heading', { name: 'You blocked this person' })).toBeVisible()
  await expect(post).toHaveCount(0)
  // Start with an empty server page so cached rows cannot mask a missing refresh.
  await reloadPage(page)
  await expect(page.getByRole('heading', { name: 'You blocked this person' })).toBeVisible()
  await page.getByRole('button', { name: 'Unblock', exact: true }).press('Enter')
  await expect(post).toBeVisible()
  await expect(page.getByRole('region', { name: 'Posts', exact: true })).toBeFocused()
})
