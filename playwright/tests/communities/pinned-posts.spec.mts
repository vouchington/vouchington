import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import {
  navigateTo,
  randomSuffix,
  requireTestValue,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { insertTestCommunityPostReview } from '../../../backend/test-helpers/entities/community-post-reviews.mts'
import { insertTestPost } from '../../../backend/test-helpers/entities/posts.mts'

let COMMUNITY_SLUG = ''
let moderatorUserId = ''
let firstPostId = ''
let firstPostTitle = ''
let secondPostId = ''
let secondPostTitle = ''

test.describe('Community Pinned Posts', () => {
  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()

    const owner = requireTestValue(
      await createTestUser({ username: `pinned-owner-${suffix}` }),
      'Failed to create owner',
    )
    const moderator = requireTestValue(
      await createTestUser({ username: `pinned-mod-${suffix}` }),
      'Failed to create moderator',
    )
    moderatorUserId = moderator.id

    COMMUNITY_SLUG = `pw-pinned-posts-playwright-${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      name: `PW Pinned Posts Playwright ${suffix}`,
      slug: COMMUNITY_SLUG,
      visibility: 'public',
    })
    await insertTestCommunityMember({
      communityId: community.id,
      role: 'owner',
      userId: owner.id,
    })
    await insertTestCommunityMember({
      communityId: community.id,
      role: 'moderator',
      userId: moderator.id,
    })

    firstPostTitle = `First Pin Post ${suffix}`
    firstPostId = await insertTestPost({
      communityId: community.id,
      createdById: owner.id,
      markdown: 'First post to pin.',
      slug: `first-pin-post-${suffix}`,
      title: firstPostTitle,
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: firstPostId,
      submittedById: owner.id,
    })

    secondPostTitle = `Second Pin Post ${suffix}`
    secondPostId = await insertTestPost({
      communityId: community.id,
      createdById: owner.id,
      markdown: 'Second post to pin.',
      slug: `second-pin-post-${suffix}`,
      title: secondPostTitle,
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: secondPostId,
      submittedById: owner.id,
    })
  })

  test('community moderator pins two posts, reorders them, sees updated pin order persist across reload, then unpins one', async ({
    page,
  }) => {
    await loginAsUser(page, moderatorUserId)
    await navigateTo(page, `/communities/${COMMUNITY_SLUG}`)

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByTestId('community-feed-pinned-badge')).toHaveCount(0)

    await page.getByTestId('community-nav-moderation').click()
    await page.getByTestId('community-nav-pinned-posts').click()

    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}/settings/pinned-posts`)
    await expect(page.getByTestId('pinned-posts-page-heading')).toBeVisible()

    const titleByPostId = new Map<string, string>([
      [firstPostId, firstPostTitle],
      [secondPostId, secondPostTitle],
    ])

    // Pin the first available post and record which title became pin #1
    const pinFirstPromise = page.waitForResponse(
      resp => resp.url().includes('/pinned-posts') && resp.request().method() === 'PUT',
    )
    await page.getByTestId('pinned-posts-manager-pin-post').first().click()
    const pinFirstResponse = await pinFirstPromise
    expect(pinFirstResponse.ok()).toBe(true)
    await expect(page.getByTestId('pinned-posts-manager-remove-pin')).toHaveCount(1)

    const firstPinPayload = pinFirstResponse.request().postDataJSON() as { post_ids: string[] }
    const firstPinnedTitle = requireTestValue(
      titleByPostId.get(firstPinPayload.post_ids[0]),
      'Expected first pinned post title',
    )

    // Pin the remaining available post as pin #2
    const pinSecondPromise = page.waitForResponse(
      resp => resp.url().includes('/pinned-posts') && resp.request().method() === 'PUT',
    )
    await page.getByTestId('pinned-posts-manager-pin-post').first().click()
    const pinSecondResponse = await pinSecondPromise
    expect(pinSecondResponse.ok()).toBe(true)
    await expect(page.getByTestId('pinned-posts-manager-remove-pin')).toHaveCount(2)

    const secondPinPayload = pinSecondResponse.request().postDataJSON() as { post_ids: string[] }
    const secondPinnedTitle = requireTestValue(
      titleByPostId.get(secondPinPayload.post_ids[1]),
      'Expected second pinned post title',
    )

    // Move pin #2 up so it becomes pin #1
    const moveUpButton = page.getByTestId('pinned-posts-manager-move-up').nth(1)
    await expect(moveUpButton).toBeEnabled()
    const reorderPromise = page.waitForResponse(
      resp => resp.url().includes('/pinned-posts') && resp.request().method() === 'PUT',
    )
    await moveUpButton.click()
    const reorderResponse = await reorderPromise
    expect(reorderResponse.ok()).toBe(true)
    await expect(moveUpButton).toBeEnabled()

    // Navigate to community feed and verify both pins appear in the updated order
    await page.getByTestId('community-nav-posts').click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}`)
    await expect(page.getByTestId('community-feed-pinned-badge')).toHaveCount(2)
    await expect(page.getByTestId('post-card-root').nth(0)).toContainText(secondPinnedTitle)
    await expect(page.getByTestId('post-card-root').nth(1)).toContainText(firstPinnedTitle)

    // Reload and confirm the reordered pins persist
    await page.reload()
    await waitForBelowFoldHydration(page)
    await expect(page.getByTestId('community-feed-pinned-badge')).toHaveCount(2)
    await expect(page.getByTestId('post-card-root').nth(0)).toContainText(secondPinnedTitle)
    await expect(page.getByTestId('post-card-root').nth(1)).toContainText(firstPinnedTitle)

    // Return to pinned-posts settings, move #1 back down via move-down, unpin #1, and verify only the other remains pinned
    await page.getByTestId('community-nav-moderation').click()
    await page.getByTestId('community-nav-pinned-posts').click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}/settings/pinned-posts`)
    await expect(page.getByTestId('pinned-posts-page-heading')).toBeVisible()

    const moveDownButton = page.getByTestId('pinned-posts-manager-move-down').first()
    await expect(moveDownButton).toBeEnabled()
    const moveDownPromise = page.waitForResponse(
      resp => resp.url().includes('/pinned-posts') && resp.request().method() === 'PUT',
    )
    await moveDownButton.click()
    const moveDownResponse = await moveDownPromise
    expect(moveDownResponse.ok()).toBe(true)
    await expect(moveDownButton).toBeEnabled()

    const unpinPromise = page.waitForResponse(
      resp => resp.url().includes('/pinned-posts') && resp.request().method() === 'PUT',
    )
    await page.getByTestId('pinned-posts-manager-remove-pin').first().click()
    const unpinResponse = await unpinPromise
    expect(unpinResponse.ok()).toBe(true)
    await expect(page.getByTestId('pinned-posts-manager-remove-pin')).toHaveCount(1)

    await page.getByTestId('community-nav-posts').click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}`)
    await expect(page.getByTestId('community-feed-pinned-badge')).toHaveCount(1)
    await expect(page.getByTestId('post-card-root').first()).toContainText(secondPinnedTitle)
  })
})
