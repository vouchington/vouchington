import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
  insertTestPost,
  setTestCommunityPostReviewAutomodFlag,
} from '../../../backend/test-helpers/index.mts'

let ownerUserId = ''
let communitySlug = ''
let postTitle = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUser({ username: `automod-hold-owner-${suffix}` }),
    'Failed to create owner user',
  )
  ownerUserId = owner.id
  communitySlug = `automod-hold-${suffix}`
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: communitySlug,
    name: `Automod Hold Test ${suffix}`,
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const rule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
    slotAllocated: true,
    prompt: 'No advertising',
  })
  postTitle = `Automod held post ${suffix}`
  const postId = await insertTestPost({
    title: postTitle,
    slug: `automod-held-${suffix}`,
    createdById: owner.id,
    markdown: 'Post held by automod until a moderator decides.',
    communityId: community.id,
  })
  await insertTestPendingCommunityPostReview({
    communityId: community.id,
    postId,
    submittedById: owner.id,
  })
  await setTestCommunityPostReviewAutomodFlag({ postId, action: 'hold', ruleId: rule.id })
  await insertTestAgentModeration({
    postId,
    agentId: rule.agent_id,
    promptId: rule.id,
    flagged: true,
  })

  // A second post the same rule list approved: automod's approval is flagged when it approves.
  const approveRule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
    slotAllocated: true,
    prompt: 'Community questions',
  })
  const approvedPostId = await insertTestPost({
    title: `Automod approved post ${suffix}`,
    slug: `automod-approved-${suffix}`,
    createdById: owner.id,
    markdown: 'Post approved by automod.',
    communityId: community.id,
  })
  const approvedAt = new Date()
  await insertTestCommunityPostReview({
    communityId: community.id,
    postId: approvedPostId,
    submittedById: owner.id,
    approvedAt,
  })
  await setTestCommunityPostReviewAutomodFlag({
    postId: approvedPostId,
    action: 'approve',
    ruleId: approveRule.id,
    flaggedAt: approvedAt,
  })
  await insertTestAgentModeration({
    postId: approvedPostId,
    agentId: approveRule.agent_id,
    promptId: approveRule.id,
    flagged: true,
  })
})

test.describe('Community automod hold and approval', () => {
  test('moderator sees why a post waits and labels the hold', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/communities/${communitySlug}/settings/moderation`)

    await page.getByTestId('mod-queue-tab-posts').click()
    const title = page.getByTestId('mod-queue-post-title').filter({ hasText: postTitle })
    const postCard = page.getByTestId('mod-queue-post-card').filter({ has: title })
    await expect(postCard.getByTestId('post-automod-hold-badge')).toBeVisible()
    await expect(postCard.getByTestId('post-automod-hold-rule')).toContainText('No advertising')

    const panel = page.getByTestId('community-automod-review-panel')
    await expect(panel.getByTestId('automod-wrong-hold-button')).toBeVisible()
    const correctHold = panel.getByTestId('automod-correct-hold-button')
    await correctHold.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    const responsePromise = page.waitForResponse(
      r => r.ok() && r.url().includes('/feedback') && r.request().method() === 'POST',
    )
    await correctHold.click()
    await responsePromise

    await expect(panel.getByTestId('automod-wrong-approval-button')).toBeVisible()
    const approvalResponse = page.waitForResponse(
      r => r.ok() && r.url().includes('/feedback') && r.request().method() === 'POST',
    )
    await panel.getByTestId('automod-correct-approval-button').click()
    await approvalResponse
  })
})
