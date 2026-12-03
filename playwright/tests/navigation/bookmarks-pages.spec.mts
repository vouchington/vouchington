import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts, type Page } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, randomSuffix } from 'vouchington-tooling/playwright'
import { insertTestPost } from '../../../backend/test-helpers/index.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { getAsideLocator } from '../../helpers/aside-locator.mts'

let savePostId: string
let savePostTitle: string
let hidePostId: string
let hidePostTitle: string
let followTopicId: string
let followTopicName: string
let muteTopicId: string
let muteTopicName: string

function waitForBookmarkMutation(page: Page) {
  return page.waitForResponse(
    response =>
      response.url().includes('/api/v1/bookmarks/') &&
      response.request().method() !== 'GET' &&
      response.status() < 400,
  )
}

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()

  savePostTitle = `Bookmark Save Post ${suffix}`
  savePostId = await insertTestPost({
    title: savePostTitle,
    slug: `pw-bookmark-save-${suffix}`,
    createdById: TEST_USER_ID,
    markdown: 'Post fixture for bookmark save and unsave flow.',
    postType: 'discussion',
  })

  hidePostTitle = `Bookmark Hide Post ${suffix}`
  hidePostId = await insertTestPost({
    title: hidePostTitle,
    slug: `pw-bookmark-hide-${suffix}`,
    createdById: TEST_USER_ID,
    markdown: 'Post fixture for bookmark hide and unhide flow.',
    postType: 'discussion',
  })

  followTopicName = `Bookmark Follow Topic ${suffix}`
  followTopicId = (await insertTestTopic(followTopicName, `pw-bookmark-follow-topic-${suffix}`)).id

  muteTopicName = `Bookmark Mute Topic ${suffix}`
  muteTopicId = (await insertTestTopic(muteTopicName, `pw-bookmark-mute-topic-${suffix}`)).id
})

test.describe('Bookmarks user flows', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
  })

  test('save and unsave post flow updates /my/posts/saved', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, `/discussion/${savePostId}`)

    const saveButton = page.getByTestId('post-save-button')
    await expect(saveButton).toBeEnabled()
    const saveMutation = waitForBookmarkMutation(page)
    await saveButton.click()
    await saveMutation
    await expect(saveButton).toHaveAttribute('aria-pressed', 'true')

    await ensureSidebarOpen(page)
    await page.getByTestId('sidebar-nav-my-posts-saved').click()
    await expect(page).toHaveURL('/my/posts/saved')
    await expect(page.getByTestId('my-posts-saved-page')).toBeVisible()

    const row = page.getByTestId('post-relation-row').filter({ hasText: savePostTitle })
    await expect(row).toBeVisible()

    const removeAction = row.getByTestId('relation-management-action')
    await expect(removeAction).toBeEnabled()
    const unsaveMutation = waitForBookmarkMutation(page)
    await removeAction.click()
    await unsaveMutation
    await expect(row).toHaveCount(0)

    await reloadPage(page)
    await expect(page.getByTestId('my-posts-saved-page')).toBeVisible()
    await expect(row).toHaveCount(0)
  })

  test('hide and unhide post flow updates /my/posts/hidden', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, `/discussion/${hidePostId}`)

    const hideButton = page.getByTestId('hide-button')
    await expect(hideButton).toBeEnabled()
    await hideButton.click()
    await expect(page).toHaveURL('/feed/news')

    const navbar = page.getByTestId('navbar')
    await navbar.getByTestId('intent-switcher-trigger').click()
    await page.getByTestId('intent-switcher-item-posts').click()
    await expect(page).toHaveURL('/feed/posts')

    await ensureSidebarOpen(page)
    await page.getByTestId('sidebar-nav-my-posts-hidden').click()
    await expect(page).toHaveURL('/my/posts/hidden')
    await expect(page.getByTestId('my-posts-hidden-page')).toBeVisible()

    const row = page.getByTestId('post-relation-row').filter({ hasText: hidePostTitle })
    await expect(row).toBeVisible()

    const removeAction = row.getByTestId('relation-management-action')
    await expect(removeAction).toBeEnabled()
    const unhideMutation = waitForBookmarkMutation(page)
    await removeAction.click()
    await unhideMutation
    await expect(row).toHaveCount(0)

    await reloadPage(page)
    await expect(page.getByTestId('my-posts-hidden-page')).toBeVisible()
    await expect(row).toHaveCount(0)
  })

  test('follow and unfollow topic flow updates /my/topics/following', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, `/topic/${followTopicId}`)

    const followButton = page.getByTestId('topic-detail-header').getByTestId('follow-button')
    await expect(followButton).toBeEnabled()
    const followMutation = waitForBookmarkMutation(page)
    await followButton.click()
    await followMutation
    await expect(followButton).toHaveAttribute('aria-pressed', 'true')

    await ensureSidebarOpen(page)
    await page.getByTestId('sidebar-nav-my-topics-following').click()
    await expect(page).toHaveURL('/my/topics/following')
    await expect(page.getByTestId('my-topics-following-page')).toBeVisible()

    const topicCard = page.getByTestId('topic-card').filter({ hasText: followTopicName })
    await expect(topicCard).toBeVisible()

    const listFollowButton = topicCard.getByTestId('follow-button')
    await expect(listFollowButton).toBeEnabled()
    await expect(listFollowButton).toHaveAttribute('aria-pressed', 'true')
    const unfollowMutation = waitForBookmarkMutation(page)
    await listFollowButton.click()
    await unfollowMutation
    await expect(listFollowButton).toHaveAttribute('aria-pressed', 'false')

    await reloadPage(page)
    await expect(page.getByTestId('my-topics-following-page')).toBeVisible()
    await expect(topicCard).toHaveCount(0)
  })

  test('mute and unmute topic flow updates /my/topics/muted', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, `/topic/${muteTopicId}`)

    const muteButton = getAsideLocator(page, 'entity-bookmark-button')
    await expect(muteButton).toBeVisible()
    await expect(muteButton).toBeEnabled()
    const muteMutation = waitForBookmarkMutation(page)
    await muteButton.click()
    await muteMutation
    await expect(muteButton).toHaveAttribute('aria-pressed', 'true')

    await ensureSidebarOpen(page)
    await page.getByTestId('sidebar-nav-my-topics-muted').click()
    await expect(page).toHaveURL('/my/topics/muted')
    await expect(page.getByTestId('my-topics-muted-page')).toBeVisible()

    const topicCard = page.getByTestId('topic-card').filter({ hasText: muteTopicName })
    await expect(topicCard).toBeVisible()
    // Follow/Mute buttons inside TopicCard are suppressed via hideBookmarkActions.
    await expect(topicCard.getByTestId('follow-button')).toHaveCount(0)

    const unmuteAction = page.getByTestId('relation-management-action')
    await expect(unmuteAction).toHaveCount(1)
    await expect(unmuteAction).toBeEnabled()
    const unmuteMutation = waitForBookmarkMutation(page)
    await unmuteAction.click()
    await unmuteMutation
    await expect(topicCard).toHaveCount(0)

    await reloadPage(page)
    await expect(page.getByTestId('my-topics-muted-page')).toBeVisible()
    await expect(topicCard).toHaveCount(0)
  })
})
