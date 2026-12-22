import { navigateTo } from '../../helpers/hydration.mts'
import { waitForCommentTree } from '../../helpers/comments.mts'
import { test, expect } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestMembership,
  createTestUserWithAge,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'

const POST_LIMIT_PATTERN = /posting limit/i
const COMMENT_LIMIT_PATTERN = /commenting limit/i
const RETRY_TIME_PATTERN = /try again in \d+ (?:second|minute|hour)s?/i

async function createPlusUser(prefix: string) {
  const suffix = randomSuffix()
  const user = requireTestValue(
    await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { username: `${prefix}-${suffix}` }),
    `Failed to create Plus test user (${prefix})`,
  )
  await createTestMembership({
    user_id: user.id,
    plan: 'plus',
    status: 'active',
  })
  return { user, suffix }
}

test.describe('Plus member contribution limits', () => {
  test('after a post, the limit message names the reset time and shows no plan upsell', async ({
    page,
  }) => {
    const { user: plusUser, suffix } = await createPlusUser('pw-plus-post')
    const communityName = `PW Plus Limit ${suffix}`
    const communitySlug = `pw-plus-limit-${suffix}`
    const community = await insertTestCommunity({
      name: communityName,
      slug: communitySlug,
      createdById: plusUser.id,
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: plusUser.id,
      role: 'member',
    })

    await loginAsUser(page, plusUser.id)
    await navigateTo(page, `/communities/${communitySlug}`)

    const startDiscussionLink = page.getByTestId('community-feed-start-discussion')
    await expect(startDiscussionLink).toBeVisible()
    await startDiscussionLink.click()
    await expect(page).toHaveURL(`/discussions/create?community=${communitySlug}`)

    const titleInput = page.getByTestId('post-form-title-input')
    await expect(titleInput).toBeEnabled()
    await titleInput.pressSequentially(`Plus limit post ${suffix}`)
    await page
      .getByTestId('post-form-content-textarea')
      .pressSequentially('Testing Plus member posting limit messaging after a single discussion.')

    const submitButton = page.getByTestId('post-form-submit')
    await expect(submitButton).toBeEnabled()
    const createPostResponse = page.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === `/api/v1/communities/${communitySlug}/posts`,
    )
    await submitButton.click()
    expect((await createPostResponse).status()).toBe(201)
    await page.waitForURL(/\/discussion\//)

    // Return to the community via the breadcrumb link: the community page explains the wait before clicking Start Discussion.
    await page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: communityName })
      .click()
    await expect(page).toHaveURL(`/communities/${communitySlug}`)
    const communityWait = page.getByTestId('community-contribute-wait')
    await expect(communityWait).toBeVisible()
    await expect(communityWait).toContainText(POST_LIMIT_PATTERN)
    await expect(communityWait).toContainText(RETRY_TIME_PATTERN)

    // Clicking Start Discussion opens /discussions/create showing the posting limit and reset time without a plan upsell.
    await startDiscussionLink.click()
    await expect(page).toHaveURL(`/discussions/create?community=${communitySlug}`)
    await expect(page.getByTestId('contribution-gated-cta')).toBeVisible()
    await expect(page.getByTestId('post-form')).not.toBeAttached()
    const description = page.getByTestId('contribution-gated-cta-description')
    await expect(description).toContainText(POST_LIMIT_PATTERN)
    await expect(description).toContainText(RETRY_TIME_PATTERN)
    await expect(page.getByTestId('contribution-gated-cta-primary')).toHaveCount(0)
    await expect(page.getByTestId('contribution-gated-cta-secondary')).toHaveCount(0)
  })

  test.describe('comment 429 limit toast', () => {
    test.use({
      allowErrorToasts:
        'Asserts the specific commenting limit toast on 429 CONTRIBUTION_QUOTA_EXCEEDED',
    })

    test('comment 429 shows the specific commenting limit and reset time message', async ({
      page,
    }) => {
      const { user: plusUser, suffix } = await createPlusUser('pw-plus-comment')
      const author = requireTestValue(
        await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, {
          username: `pw-plus-author-${suffix}`,
        }),
        'Failed to create discussion author',
      )
      const postId = await insertTestPost({
        title: `Plus comment limit discussion ${suffix}`,
        slug: `pw-plus-comment-post-${suffix}`,
        createdById: author.id,
        markdown: 'Discussion for verifying Plus comment contribution limit messaging.',
        postType: 'discussion',
      })

      await loginAsUser(page, plusUser.id)
      await navigateTo(page, `/discussion/${postId}`)

      await waitForCommentTree(page.getByTestId('comment-tree'))
      const textarea = page.getByTestId('root-comment-textarea')
      const commentForm = page.locator('form', { has: textarea })
      const submitButton = commentForm.getByTestId('comment-reply-submit')

      // First comment succeeds and uses the Plus 1-per-10-min comment window.
      const firstComment = `First Plus comment ${suffix}`
      await expect(textarea).toBeEnabled()
      await textarea.click()
      await textarea.pressSequentially(firstComment)
      await expect(submitButton).toBeEnabled()
      const firstResponsePromise = page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/v1/posts',
      )
      await submitButton.click()
      expect((await firstResponsePromise).status()).toBe(201)
      await expect(
        page.getByTestId('comment-node-content').filter({ hasText: firstComment }),
      ).toBeVisible()

      // Second comment within the window hits 429 CONTRIBUTION_QUOTA_EXCEEDED with retry_after_seconds.
      await textarea.click()
      await textarea.pressSequentially(`Second Plus comment ${suffix}`)
      await expect(submitButton).toBeEnabled()
      const secondResponsePromise = page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/v1/posts',
      )
      await submitButton.click()
      expect((await secondResponsePromise).status()).toBe(429)

      const errorToast = page
        .locator('[data-sonner-toast][data-type="error"]')
        .filter({ hasText: COMMENT_LIMIT_PATTERN })
      await expect(errorToast).toBeVisible()
      await expect(errorToast).toContainText(RETRY_TIME_PATTERN)
      await expect(errorToast).not.toContainText(/too many requests/i)

      const inlineAlert = commentForm.getByRole('alert')
      await expect(inlineAlert).toBeVisible()
      await expect(inlineAlert).toContainText(COMMENT_LIMIT_PATTERN)
      await expect(inlineAlert).toContainText(RETRY_TIME_PATTERN)
      await expect(inlineAlert).not.toContainText(/too many requests/i)
      await expect(inlineAlert.getByRole('link')).toHaveCount(0)
    })
  })
})
