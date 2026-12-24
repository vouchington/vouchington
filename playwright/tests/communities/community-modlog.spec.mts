import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestModeratorAction,
  insertTestPost,
  setTestCommunityPostReviewAutomodFlag,
  updatePostModerationData,
  updateTestCommunityPostReviewState,
} from '../../../backend/test-helpers/index.mts'

let emptyOwnerUserId = ''
let emptyCommunitySlug = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()

  // Empty community for empty-state and non-member 404 tests
  const emptyOwner = requireTestValue(
    await createTestUser({ username: `modlog-empty-owner-${suffix}` }),
    'Failed to create empty owner',
  )
  emptyOwnerUserId = emptyOwner.id
  emptyCommunitySlug = `modlog-empty-${suffix}`
  const emptyCommunity = await insertTestCommunity({
    createdById: emptyOwner.id,
    slug: emptyCommunitySlug,
    name: `Modlog Empty Community ${suffix}`,
    visibility: 'public',
  })
  await insertTestCommunityMember({
    communityId: emptyCommunity.id,
    userId: emptyOwner.id,
    role: 'owner',
  })
})

test.describe('community modlog', () => {
  test('owner bans a member via UI, navigates via Moderation > Mod Log, and sees the recorded ban persist across reload', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const ownerUsername = `modlog-owner-${suffix}`
    const owner = requireTestValue(
      await createTestUser({ username: ownerUsername }),
      'Failed to create owner',
    )
    const target = requireTestValue(
      await createTestUser({ username: `modlog-target-${suffix}` }),
      'Failed to create target',
    )
    const communitySlug = `modlog-test-${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: communitySlug,
      name: `Modlog Test Community ${suffix}`,
      visibility: 'public',
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: target.id,
      role: 'member',
    })

    const banReason = `Real ban reason ${suffix}`

    await loginAsUser(page, owner.id)
    await navigateTo(page, `/communities/${communitySlug}/members`)

    const banButton = page.getByTestId('community-ban-button').first()
    await expect(banButton).toBeVisible()
    await banButton.click()

    const reasonInput = page.getByTestId('community-ban-reason')
    await expect(reasonInput).toBeVisible()
    await reasonInput.pressSequentially(banReason)

    const banResponsePromise = page.waitForResponse(
      resp => resp.url().includes('/bans') && resp.request().method() === 'POST',
    )
    await page.getByTestId('community-ban-confirm').click()
    const banResponse = await banResponsePromise
    expect(banResponse.ok()).toBe(true)

    await page.getByTestId('community-nav-moderation').click()
    await page.getByTestId('community-nav-modlog').click()

    await expect(page).toHaveURL(`/communities/${communitySlug}/settings/modlog`)
    await expect(page.getByTestId('community-modlog-heading')).toBeVisible()

    const modlogRow = page.getByTestId('community-modlog-row').filter({ hasText: banReason })
    await expect(modlogRow).toBeVisible()
    await expect(modlogRow).toContainText(`@${ownerUsername}`)

    await reloadPage(page)
    await expect(page.getByTestId('community-modlog-heading')).toBeVisible()
    await expect(
      page.getByTestId('community-modlog-row').filter({ hasText: banReason }),
    ).toBeVisible()
  })

  test('owner reinstates a post a rule removed from its history row', async ({ page }) => {
    const suffix = randomSuffix()
    const owner = requireTestValue(
      await createTestUser({ username: `modlog-reinstate-owner-${suffix}` }),
      'Failed to create owner',
    )
    const communitySlug = `modlog-reinstate-${suffix}`
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: communitySlug,
      name: `Modlog Reinstate Community ${suffix}`,
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    const rule = await insertTestCommunityAgentPrompt({
      communityId: community.id,
      createdById: owner.id,
      slotAllocated: true,
    })
    const title = `Rule removed post ${suffix}`
    const postId = await insertTestPost({
      title,
      slug: `rule-removed-post-${suffix}`,
      createdById: owner.id,
      markdown: 'Post a community rule removed.',
      communityId: community.id,
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId,
      submittedById: owner.id,
    })
    await updatePostModerationData(postId, Buffer.alloc(32, 3), [], false)
    const flaggedAt = new Date()
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId,
      unpublishedAt: flaggedAt,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId,
      action: 'unpublish',
      flaggedAt,
      ruleId: rule.id,
    })
    await insertTestAgentModeration({
      postId,
      agentId: rule.agent_id,
      promptId: rule.id,
      flagged: true,
    })
    await insertTestModeratorAction({
      actorId: owner.id,
      actionType: 'remove',
      communityId: community.id,
      postId,
    })

    await loginAsUser(page, owner.id)
    await navigateTo(page, `/communities/${communitySlug}/settings/modlog`)

    const post = page.getByTestId('community-modlog-post').filter({ hasText: title })
    await expect(post).toBeVisible()
    await page.getByTestId('community-modlog-reinstate').click()

    await expect(page.getByTestId('community-modlog-reinstate')).toBeHidden()
    // The removal and the reinstatement each have a history row for the post.
    await expect(post.getByRole('link', { name: title })).toHaveCount(2)
  })

  test('owner with no moderation actions navigates via Moderation > Mod Log and sees empty state', async ({
    page,
  }) => {
    await loginAsUser(page, emptyOwnerUserId)
    await navigateTo(page, `/communities/${emptyCommunitySlug}`)

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    await page.getByTestId('community-nav-moderation').click()
    await page.getByTestId('community-nav-modlog').click()

    await expect(page).toHaveURL(`/communities/${emptyCommunitySlug}/settings/modlog`)
    await expect(page.getByTestId('community-modlog-heading')).toBeVisible()
    await expect(page.getByTestId('community-modlog-empty')).toBeVisible()
  })

  test('non-member hitting /settings/modlog gets 404 and recovers via Home link', async ({
    page,
  }) => {
    const nonMember = requireTestValue(await createTestUser(), 'Failed to create non-member')
    await loginAsUser(page, nonMember.id)
    await navigateTo(page, `/communities/${emptyCommunitySlug}/settings/modlog`)

    await expect(page.getByTestId('community-modlog-heading')).toBeHidden()
    await expect(page.getByTestId('status-page-title')).toBeVisible()

    await page.getByTestId('status-page-home-link').click()
    await expect(page).toHaveURL('/feed/news')
  })
})
