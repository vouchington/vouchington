import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { type Page, test, expect } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { createTestUserDirect } from '../../../backend/test-helpers/entities/users-direct.mts'
import { insertTestFriend } from '../../../backend/test-helpers/entities/friends.mts'
import {
  connectTestOAuthAccount,
  insertTestOAuthAccount,
} from '../../../backend/test-helpers/entities/oauth-accounts.mts'

async function seedFriendRecommendation(page: Page) {
  const user = await withCleanUser(page)
  const friend = await createTestUserDirect()
  const userGithubId = `pw-friend-${randomSuffix()}`
  const friendGithubId = `pw-friend-${randomSuffix()}`
  await insertTestOAuthAccount('github', userGithubId, null)
  await connectTestOAuthAccount('github', user.id, userGithubId)
  await insertTestOAuthAccount('github', friendGithubId, null)
  await connectTestOAuthAccount('github', friend.id, friendGithubId)
  await insertTestFriend('github', userGithubId, friendGithubId)
  return { user, friend }
}

function waitForRecommendationAction(
  page: Page,
  method: 'PUT' | 'DELETE',
  action: 'follow' | 'dismiss_recommendation',
) {
  return page.waitForResponse(
    r =>
      r.ok() &&
      r.request().method() === method &&
      r.url().includes('/api/v1/bookmarks/user/') &&
      r.url().endsWith(`/${action}`),
  )
}

test.describe('My Friend Recommendations', () => {
  test('follows a friend recommendation, persists across reload, and lists them in Following', async ({
    page,
  }) => {
    const { friend } = await seedFriendRecommendation(page)

    await navigateTo(page, '/my/friend-recommendations')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Find Friends')
    await expect(page.getByTestId('friend-recommendations-description')).toBeVisible()
    await expect(page.getByTestId('friend-recommendations-identity-link')).toHaveAttribute(
      'href',
      '/my/identity#social',
    )
    await expect(page.getByLabel('Settings navigation')).toBeHidden()
    await expect(page.getByTestId('find-friends-tab-suggestions')).toHaveAttribute(
      'aria-current',
      'page',
    )

    const followButton = page.getByTestId('friend-recommendations-list-follow')
    await expect(followButton).toBeEnabled()

    const followResponse = waitForRecommendationAction(page, 'PUT', 'follow')
    await followButton.click()
    await followResponse

    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Followed user',
    )
    await expect(followButton).toHaveCount(0)

    const emptyIdentityLink = page.getByTestId('friend-recommendations-empty-identity-link')
    await expect(emptyIdentityLink).toBeVisible()
    await expect(emptyIdentityLink).toHaveAttribute('href', '/my/identity#social')

    await reloadPage(page)
    await expect(followButton).toHaveCount(0)

    await ensureSidebarOpen(page)
    const followingNavLink = page.getByTestId('sidebar-nav-my-users-following')
    await expect(followingNavLink).toBeVisible()
    await followingNavLink.click()

    await expect(page).toHaveURL('/my/users/following')
    await expect(
      page.getByTestId('user-list-item').filter({ hasText: `@${friend.username}` }),
    ).toBeVisible()
  })

  test('dismisses a friend recommendation, shows it on Dismissed, and restores it', async ({
    page,
  }) => {
    const { friend } = await seedFriendRecommendation(page)

    await navigateTo(page, '/my/friend-recommendations')

    const dismissButton = page.getByTestId('friend-recommendations-list-dismiss')
    await expect(dismissButton).toBeEnabled()

    const dismissResponse = waitForRecommendationAction(page, 'PUT', 'dismiss_recommendation')
    await dismissButton.click()
    await dismissResponse

    await expect(dismissButton).toHaveCount(0)

    const dismissedTab = page.getByTestId('find-friends-tab-dismissed')
    await expect(dismissedTab).toBeVisible()
    await dismissedTab.click()

    await expect(page).toHaveURL('/my/friend-recommendations/dismissed')
    await expect(dismissedTab).toHaveAttribute('aria-current', 'page')
    await expect(page.getByTestId('find-friends-dismissed-page')).toBeVisible()

    const row = page.getByTestId('user-list-item').filter({ hasText: `@${friend.username}` })
    await expect(row).toBeVisible()

    const restoreButton = row.getByTestId('relation-management-action')
    await expect(restoreButton).toBeEnabled()

    const restoreResponse = waitForRecommendationAction(page, 'DELETE', 'dismiss_recommendation')
    await restoreButton.click()
    await restoreResponse

    await expect(row).toHaveCount(0)

    const suggestionsTab = page.getByTestId('find-friends-tab-suggestions')
    await expect(suggestionsTab).toBeVisible()
    await suggestionsTab.click()

    await expect(page).toHaveURL('/my/friend-recommendations')
    await expect(page.getByTestId('friend-recommendations-list-follow')).toBeVisible()
  })
})
