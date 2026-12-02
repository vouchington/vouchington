import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe('BookmarkPageHeader', () => {
  test.use({ storageState: AUTH_STATE })

  test('switches saved bookmark routes using type filter tabs and the cross-intent title dropdown', async ({
    page,
  }) => {
    await navigateTo(page, '/my/news-items/saved')

    const heading = page.getByTestId('bookmark-page-heading')
    const dropdownTrigger = page.getByTestId('bookmark-title-dropdown-trigger')

    await expect(heading).toContainText('My Saved News Items')
    await expect(dropdownTrigger).toBeVisible()
    await expect(dropdownTrigger).toBeEnabled()
    await expect(page.getByTestId('rss-bookmark-type-filter-tab').first()).toBeVisible()

    const podcastsTab = page
      .getByTestId('rss-bookmark-type-filter-tab')
      .filter({ hasText: 'Podcasts' })
    await expect(podcastsTab).toBeVisible()
    await expect(podcastsTab).toBeEnabled()
    await podcastsTab.click()

    await expect(page).toHaveURL(/\/my\/podcast-episodes\/saved/)
    await expect(heading).toContainText('My Saved Podcast Episodes')

    await expect(dropdownTrigger).toBeVisible()
    await expect(dropdownTrigger).toBeEnabled()
    await dropdownTrigger.click()

    const savedPostsItem = page.getByRole('menuitem', { name: 'My Saved Posts' })
    await expect(savedPostsItem).toBeVisible()
    await savedPostsItem.click()

    await expect(page).toHaveURL(/\/my\/posts\/saved/)
    await expect(heading).toContainText('My Saved Posts')
  })

  test('navigating to a singleton bookmark page hides the cross-intent dropdown', async ({
    page,
  }) => {
    await navigateTo(page, '/my/users/following')

    const heading = page.getByTestId('bookmark-page-heading')
    const dropdownTrigger = page.getByTestId('bookmark-title-dropdown-trigger')

    await expect(heading).toBeVisible()
    await expect(dropdownTrigger).toBeVisible()

    await ensureSidebarOpen(page)

    const followersLink = page.getByTestId('sidebar-nav-my-users-followers')
    await expect(followersLink).toBeVisible()
    await expect(followersLink).toBeEnabled()
    await followersLink.click()

    await expect(page).toHaveURL(/\/my\/users\/followers/)
    await expect(heading).toContainText('My Followers')
    await expect(dropdownTrigger).toHaveCount(0)
  })
})
