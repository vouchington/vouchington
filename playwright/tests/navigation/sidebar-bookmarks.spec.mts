import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT } from '@vouchington/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'

test.describe('Sidebar Bookmarks groups', () => {
  test.use({ storageState: AUTH_STATE })

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
  })

  test('authenticated: posts intent Bookmarks link navigates to /my/posts/saved', async ({
    page,
  }) => {
    await navigateTo(page, '/posts')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-posts-saved').click()
    await expect(page).toHaveURL('/my/posts/saved')
    await expect(page.getByTestId('my-posts-saved-page')).toBeVisible()
  })

  test('authenticated: topics intent Bookmarks link navigates to /my/topics/following', async ({
    page,
  }) => {
    await navigateTo(page, '/topics')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-topics-following').click()
    await expect(page).toHaveURL('/my/topics/following')
    await expect(page.getByTestId('my-topics-following-page')).toBeVisible()
  })

  test('authenticated: web-search intent Bookmarks link navigates to /my/urls/saved', async ({
    page,
  }) => {
    await navigateTo(page, '/domains')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-urls-saved').click()
    await expect(page).toHaveURL('/my/urls/saved')
    await expect(page.getByTestId('my-urls-saved-page')).toBeVisible()
  })

  test('authenticated: communities intent Bookmarks links navigate to community bookmark pages', async ({
    page,
  }) => {
    await navigateTo(page, '/communities')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-communities-saved').click()
    await expect(page).toHaveURL('/my/communities/saved')
    await expect(page.getByTestId('my-communities-saved-page')).toBeVisible()

    const following = sidebar.getByTestId('sidebar-nav-my-communities-proxy-following')
    await expect(following).toHaveText('Community News I Follow')
    await following.click()
    await expect(page).toHaveURL('/my/communities/proxy-following')
    await expect(page.getByTestId('my-communities-proxy-following-page')).toBeVisible()

    const muted = sidebar.getByTestId('sidebar-nav-my-communities-proxy-muted')
    await expect(muted).toHaveText('Community News I Mute')
    await muted.click()
    await expect(page).toHaveURL('/my/communities/proxy-muted')
    await expect(page.getByTestId('my-communities-proxy-muted-page')).toBeVisible()
  })

  test('authenticated: friends intent Bookmarks link navigates to /my/users/following', async ({
    page,
  }) => {
    await navigateTo(page, '/users')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-users-following').click()
    await expect(page).toHaveURL('/my/users/following')
    await expect(page.getByTestId('my-users-following-page')).toBeVisible()
  })

  test('authenticated: news intent shows News and Source Bookmarks and navigates to /my/news-items/saved', async ({
    page,
  }) => {
    await navigateTo(page, '/news')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-news-bookmarks')).toBeVisible()
    await expect(sidebar.getByTestId('sidebar-group-source-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-news-items-saved').click()
    await expect(page).toHaveURL('/my/news-items/saved')
    await expect(page.getByTestId('my-news-items-saved-page')).toBeVisible()
  })

  test('authenticated: podcasts intent shows Episode and Source Bookmarks and navigates to /my/podcast-episodes/saved', async ({
    page,
  }) => {
    await navigateTo(page, '/podcast-episodes')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-episode-bookmarks')).toBeVisible()
    await expect(sidebar.getByTestId('sidebar-group-source-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-podcast-episodes-saved').click()
    await expect(page).toHaveURL('/my/podcast-episodes/saved')
    await expect(page.getByTestId('my-podcast-episodes-saved-page')).toBeVisible()
  })

  test('authenticated: videos intent shows Video and Source Bookmarks and navigates to /my/videos/saved', async ({
    page,
  }) => {
    await navigateTo(page, '/videos')
    const sidebar = await ensureSidebarOpen(page)
    await expect(sidebar.getByTestId('sidebar-group-video-bookmarks')).toBeVisible()
    await expect(sidebar.getByTestId('sidebar-group-source-bookmarks')).toBeVisible()

    await sidebar.getByTestId('sidebar-nav-my-videos-saved').click()
    await expect(page).toHaveURL('/my/videos/saved')
    await expect(page.getByTestId('my-videos-saved-page')).toBeVisible()
  })
})
