import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, openRadixDropdown } from 'vouchington-tooling/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { SHORT_WAIT_TIMEOUT_MS } from '../../helpers/timeouts.mts'

async function selectBookmarkFamilyOption(page: Page, label: string) {
  await openRadixDropdown(page.getByTestId('bookmark-title-dropdown-trigger'))
  const item = page.getByRole('menuitem', { name: label, exact: true })
  await expect(item).toBeVisible()
  await item.click()
}

test.describe('Bookmarks family switching and RSS type tabs', () => {
  test.use({ storageState: AUTH_STATE })

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
  })

  test('saved family dropdown and RSS type filter switch across saved pages', async ({ page }) => {
    await navigateTo(page, '/my/posts/saved')
    await expect(page.getByTestId('my-posts-saved-page')).toBeVisible()

    const dropdownTargets = [
      {
        label: 'My Saved Communities',
        url: '/my/communities/saved',
        testId: 'my-communities-saved-page',
      },
      { label: 'My Saved Links', url: '/my/urls/saved', testId: 'my-urls-saved-page' },
      {
        label: 'My Saved News Items',
        url: '/my/news-items/saved',
        testId: 'my-news-items-saved-page',
      },
    ] as const
    for (const target of dropdownTargets) {
      await selectBookmarkFamilyOption(page, target.label)
      await expect(page).toHaveURL(target.url)
      await expect(page.getByTestId(target.testId)).toBeVisible()
    }

    await expect(page.getByTestId('rss-bookmark-type-filter')).toBeVisible()

    await page.getByTestId('rss-bookmark-type-filter-tab').filter({ hasText: 'Podcasts' }).click()
    await expect(page).toHaveURL('/my/podcast-episodes/saved')
    await expect(page.getByTestId('my-podcast-episodes-saved-page')).toBeVisible()
    await expect(page.getByTestId('rss-bookmark-type-filter')).toBeVisible()

    await page.getByTestId('rss-bookmark-type-filter-tab').filter({ hasText: 'Videos' }).click()
    await expect(page).toHaveURL('/my/videos/saved')
    await expect(page.getByTestId('my-videos-saved-page')).toBeVisible()
    await expect(page.getByTestId('rss-bookmark-type-filter')).toBeVisible()
  })

  test('hidden family dropdown and RSS type filter switch across hidden pages', async ({
    page,
  }) => {
    await navigateTo(page, '/my/posts/hidden')
    await expect(page.getByTestId('my-posts-hidden-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Hidden News Items')
    await expect(page).toHaveURL('/my/news-items/hidden')
    await expect(page.getByTestId('my-news-items-hidden-page')).toBeVisible()
    await expect(page.getByTestId('rss-bookmark-type-filter')).toBeVisible()

    await page.getByTestId('rss-bookmark-type-filter-tab').filter({ hasText: 'Podcasts' }).click()
    await expect(page).toHaveURL('/my/podcast-episodes/hidden')
    await expect(page.getByTestId('my-podcast-episodes-hidden-page')).toBeVisible()

    await page.getByTestId('rss-bookmark-type-filter-tab').filter({ hasText: 'Videos' }).click()
    await expect(page).toHaveURL('/my/videos/hidden')
    await expect(page.getByTestId('my-videos-hidden-page')).toBeVisible()
  })

  test('following family dropdown switches across followed entity pages and sidebar reaches followers', async ({
    page,
  }) => {
    await navigateTo(page, '/my/posts/following')
    await expect(page.getByTestId('my-posts-following-page')).toBeVisible()

    const targets = [
      {
        label: 'My Followed Topics',
        url: '/my/topics/following',
        testId: 'my-topics-following-page',
      },
      {
        label: 'My Proxy-Followed Communities',
        url: '/my/communities/proxy-following',
        testId: 'my-communities-proxy-following-page',
      },
      { label: 'My Followed Users', url: '/my/users/following', testId: 'my-users-following-page' },
    ] as const
    for (const target of targets) {
      await selectBookmarkFamilyOption(page, target.label)
      await expect(page).toHaveURL(target.url)
      await expect(page.getByTestId(target.testId)).toBeVisible()
    }

    await ensureSidebarOpen(page)
    await page.getByTestId('sidebar-nav-my-users-followers').click()
    await expect(page).toHaveURL('/my/users/followers')
    await expect(page.getByTestId('my-users-followers-page')).toBeVisible()
  })

  test('subscribed family dropdown switches between subscribed posts and user post subscriptions', async ({
    page,
  }) => {
    await navigateTo(page, '/my/posts/subscribed')
    await expect(page.getByTestId('my-posts-subscribed-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My User Post Subscriptions')
    await expect(page).toHaveURL('/my/users/subscribed-posts')
    await expect(page.getByTestId('my-users-subscribed-posts-page')).toBeVisible()
  })

  // The muted family has six pages. Chaining all six server-rendered navigations in one test spends
  // the whole 30s test budget under CI load, so two tests of three hops each cover them.
  test('muted family dropdown switches across muted community, domain and news source pages', async ({
    page,
  }) => {
    await navigateTo(page, '/my/topics/muted')
    await expect(page.getByTestId('my-topics-muted-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Proxy-Muted Communities')
    await expect(page).toHaveURL('/my/communities/proxy-muted')
    await expect(page.getByTestId('my-communities-proxy-muted-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Muted Domains')
    await expect(page).toHaveURL('/my/domains/muted')
    await expect(page.getByTestId('my-domains-muted-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Muted News Sources')
    await expect(page).toHaveURL('/my/news-sources/muted')
    await expect(page.getByTestId('my-news-sources-muted-page')).toBeVisible()
  })

  test('muted family dropdown switches across muted podcast, channel and user pages', async ({
    page,
  }) => {
    await navigateTo(page, '/my/topics/muted')
    await expect(page.getByTestId('my-topics-muted-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Muted Podcasts')
    await expect(page).toHaveURL('/my/podcasts/muted')
    await expect(page.getByTestId('my-podcasts-muted-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Muted Channels')
    await expect(page).toHaveURL('/my/channels/muted')
    await expect(page.getByTestId('my-channels-muted-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Muted Users')
    await expect(page).toHaveURL('/my/users/muted')
    await expect(page.getByTestId('my-users-muted-page')).toBeVisible()
  })

  test('blocked family dropdown switches across blocked entity pages', async ({ page }) => {
    await navigateTo(page, '/my/topics/blocked')
    await expect(page.getByTestId('my-topics-blocked-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Blocked Domains')
    await expect(page).toHaveURL('/my/domains/blocked')
    await expect(page.getByTestId('my-domains-blocked-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Blocked Users')
    await expect(page).toHaveURL('/my/users/blocked')
    await expect(page.getByTestId('my-users-blocked-page')).toBeVisible()
  })

  test('viewed-items family dropdown and RSS type filter switch across recently viewed item pages', async ({
    page,
  }) => {
    await navigateTo(page, '/my/topics/viewed')
    await expect(page.getByTestId('my-topics-viewed-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Recently Viewed News Items')
    await expect(page).toHaveURL('/my/news-items/viewed')
    await expect(page.getByTestId('my-news-items-viewed-page')).toBeVisible()
    await expect(page.getByTestId('rss-bookmark-type-filter')).toBeVisible()

    await page.getByTestId('rss-bookmark-type-filter-tab').filter({ hasText: 'Podcasts' }).click()
    await expect(page).toHaveURL('/my/podcast-episodes/viewed')
    await expect(page.getByTestId('my-podcast-episodes-viewed-page')).toBeVisible()

    await page.getByTestId('rss-bookmark-type-filter-tab').filter({ hasText: 'Videos' }).click()
    await expect(page).toHaveURL('/my/videos/viewed')
    await expect(page.getByTestId('my-videos-viewed-page')).toBeVisible()
  })

  test('viewed-sources family dropdown switches across recently viewed source pages', async ({
    page,
  }) => {
    await navigateTo(page, '/my/news-sources/viewed')
    await expect(page.getByTestId('my-news-sources-viewed-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Recently Viewed Podcasts')
    await expect(page).toHaveURL('/my/podcasts/viewed')
    await expect(page.getByTestId('my-podcasts-viewed-page')).toBeVisible()

    await selectBookmarkFamilyOption(page, 'My Recently Viewed Channels')
    await expect(page).toHaveURL('/my/channels/viewed')
    await expect(page.getByTestId('my-channels-viewed-page')).toBeVisible()
  })

  test('command palette navigates to dismissed topic recommendations', async ({ page }) => {
    await navigateTo(page, '/my/topics/following')
    await expect(page.getByTestId('my-topics-following-page')).toBeVisible()

    await page.keyboard.press('ControlOrMeta+k')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByTestId('search-input').pressSequentially('Dismissed')

    const shortcut = page.getByTestId('search-page-shortcut-my-topics-dismissed-recommendations')
    await expect(shortcut).toBeVisible({ timeout: SHORT_WAIT_TIMEOUT_MS })
    await shortcut.click()

    await expect(page).toHaveURL('/my/topics/dismissed-recommendations')
    await expect(page.getByTestId('my-topics-dismissed-recommendations-page')).toBeVisible()
  })

  test(
    'legacy /my/users/dismissed-recommendations redirects to friend recommendations dismissed',
    { tag: '@smoke' },
    async ({ page }) => {
      await navigateTo(page, '/my/users/dismissed-recommendations')
      await expect(page).toHaveURL('/my/friend-recommendations/dismissed')
      await expect(page.getByTestId('find-friends-dismissed-page')).toBeVisible()
    },
  )
})
