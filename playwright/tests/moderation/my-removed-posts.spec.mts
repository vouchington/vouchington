import { navigateTo } from '../../helpers/hydration.mts'
import {
  test,
  expect,
  protectPlaywrightHookTimeouts,
  withMonitoredPage,
} from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
  insertTestCommunityPostReview,
} from '../../../backend/test-helpers/index.mts'

let moderatorUserId = ''
let authorUserId = ''
let communityId = ''
let communitySlug = ''
let postId = ''
let postSlug = ''
let postTitle = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()

  const owner = requireTestValue(
    await createTestUser({ username: `removed-posts-owner-${suffix}` }),
    'Failed to create owner',
  )
  const moderator = requireTestValue(
    await createTestUser({ username: `removed-posts-mod-${suffix}` }),
    'Failed to create moderator',
  )
  moderatorUserId = moderator.id

  const author = requireTestValue(
    await createTestUser({ username: `removed-posts-user-${suffix}` }),
    'Failed to create author',
  )
  authorUserId = author.id

  communitySlug = `removed-posts-test-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: communitySlug,
    name: `Removed Posts Test Community ${suffix}`,
    visibility: 'public',
  })
  communityId = community.id

  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: moderator.id,
    role: 'moderator',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: author.id,
    role: 'member',
  })

  postTitle = `Removed post title ${suffix}`
  postSlug = `removed-post-${suffix}`
  postId = await insertTestPost({
    title: postTitle,
    slug: postSlug,
    createdById: author.id,
    markdown: 'Test post content.',
    communityId: community.id,
  })

  await insertTestCommunityPostReview({
    communityId: community.id,
    postId,
    submittedById: author.id,
  })
})

test.describe('My Removed Posts — /my/removed-posts page', () => {
  test('community moderator unpublishes a member post; author sees it on /my/removed-posts, opens appeal dialog, and follows community link', async ({
    page,
    browser,
  }, testInfo) => {
    await loginAsUser(page, moderatorUserId)
    await navigateTo(page, `/discussion/${postSlug}`)

    await expect(page.getByRole('heading', { level: 1 })).toContainText(postTitle)

    await page.getByTestId('post-detail-overflow-trigger').click()
    await page.getByTestId('post-unpublish-from-community-trigger').click()
    await expect(page.getByTestId('post-unpublish-from-community-dialog')).toBeVisible()

    const unpublishPromise = page.waitForResponse(
      resp =>
        resp.url().includes(`/api/v1/communities/${communityId}/posts/${postId}`) &&
        resp.request().method() === 'PATCH',
    )
    await page.getByTestId('post-unpublish-from-community-confirm').click()
    const unpublishResponse = await unpublishPromise
    expect(unpublishResponse.ok()).toBe(true)
    await expect(page.getByTestId('post-unpublish-from-community-trigger')).not.toBeAttached()

    await withMonitoredPage(browser, testInfo, async authorPage => {
      await loginAsUser(authorPage, authorUserId)
      await navigateTo(authorPage, '/my/removed-posts')

      await expect(authorPage.getByTestId('my-removed-posts-page')).toBeVisible()
      await expect(authorPage.getByTestId('my-removed-posts-list')).toBeVisible()
      await expect(authorPage.getByTestId('my-removed-posts-load-more')).toBeHidden()

      const removedItem = authorPage
        .getByTestId('my-removed-post-item')
        .filter({ hasText: postTitle })
      await expect(removedItem).toBeVisible()
      await expect(removedItem.getByTestId('my-removed-post-title')).toContainText(postTitle)
      await expect(removedItem.getByTestId('my-removed-post-date')).toBeVisible()

      const appealTrigger = removedItem.getByTestId('appeal-dialog-trigger')
      await expect(appealTrigger).toBeVisible()
      await appealTrigger.click()
      await expect(authorPage.getByTestId('appeal-form')).toBeVisible()

      await authorPage.keyboard.press('Escape')
      await expect(authorPage.getByTestId('appeal-form')).toBeHidden()

      await removedItem.getByRole('link', { name: communitySlug }).click()
      await expect(authorPage).toHaveURL(`/communities/${communitySlug}`)
    })
  })

  test('clean user navigates via Moderation settings menu to /my/removed-posts and sees empty state', async ({
    page,
  }) => {
    const cleanUser = requireTestValue(await createTestUser(), 'Failed to create clean user')

    await loginAsUser(page, cleanUser.id)
    await navigateTo(page, '/my/account-status')

    await expect(page.getByTestId('my-account-status-page')).toBeVisible()

    await page.getByTestId('settings-nav-moderation-tab').click()
    await page.getByTestId('settings-nav-dropdown-removed-posts').click()

    await expect(page).toHaveURL('/my/removed-posts')
    await expect(page.getByTestId('my-removed-posts-empty')).toBeVisible()
  })
})
