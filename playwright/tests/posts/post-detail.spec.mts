import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { insertPersonalizedPostFixture } from '../../helpers/insert-personalized-fixtures.mts'
import { voteChoice, voteTrigger } from '../../helpers/semantic-vote.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'
import {
  navigateTo,
  randomSuffix,
  requireTestValue,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Post Detail Pages', () => {
  test.use({ storageState: AUTH_STATE })
  // Requires seed data:
  // - Discussion:  '019c64e6-f720-7001-a001-000000000001'
  // - Review:      '019c64e6-f720-7002-a002-000000000001'
  // - Data Point:  '019c64e6-f720-7003-a003-000000000001'
  // - Story:       '019c64e6-f720-7004-a004-000000000001'
  // - Article:     '019c64e6-f720-7005-a005-000000000001'
  // - Blog Post:   '019c64e6-f720-7006-a006-000000000001'

  const POST_TYPE_CASES = [
    {
      type: 'discussion',
      segment: 'discussion',
      id: '019c64e6-f720-7001-a001-000000000001',
      badgeType: 'discussion',
      contentTarget: 'heading',
      contentRegex: /What are the best ways to redeem/,
    },
    {
      type: 'review',
      segment: 'review',
      id: '019c64e6-f720-7002-a002-000000000001',
      badgeType: 'review',
      contentTarget: 'heading',
      contentRegex: /Great travel card/,
    },
    {
      type: 'data_point',
      segment: 'data-point',
      id: '019c64e6-f720-7003-a003-000000000001',
      badgeType: 'data_point',
      contentTarget: 'content',
      contentRegex: /Approved with 720 credit score/,
    },
    {
      type: 'story',
      segment: 'story',
      id: '019c64e6-f720-7004-a004-000000000001',
      badgeType: 'story',
      contentTarget: 'heading',
      // Story posts have markdown='' so the body is empty; match the title instead
      contentRegex: /Behind the points and miles community/,
    },
    {
      type: 'article',
      segment: 'article',
      id: '019c64e6-f720-7005-a005-000000000001',
      badgeType: 'article',
      contentTarget: 'heading',
      contentRegex: /Beginner's guide to credit card rewards/,
    },
    {
      type: 'blog_post',
      segment: 'blog-post',
      id: '019c64e6-f720-7006-a006-000000000001',
      badgeType: 'blog_post',
      contentTarget: 'heading',
      contentRegex: /What's new on Voucha this week/,
    },
  ] as const

  test('vouch and disavow votes update post score and persist after reload', async ({ page }) => {
    const suffix = randomSuffix()
    const contributor = requireTestValue(
      await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      'Failed to create post vote contributor',
    )
    const postId = await insertTestPost({
      title: `Post Vote Test ${suffix}`,
      slug: `pw-post-vote-${suffix}`,
      createdById: TEST_USER_ID,
      markdown: 'Post vote test body.',
      postType: 'discussion',
    })

    await loginAsUser(page, contributor.id)
    await navigateTo(page, `/discussion/${postId}`)
    await waitForBelowFoldHydration(page)

    const trigger = voteTrigger(page, 'score-vote').first()
    await expect(trigger).toBeVisible()

    const vouchResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/posts/${postId}/vote`) &&
        r.status() < 400,
    )
    await trigger.click()
    await voteChoice(page, 'score-vote', 'vouch').click()
    await vouchResponse

    await expect(trigger).toContainText('Vouch')
    await expect(page.getByTestId('vote-count-up').first()).toContainText('+1')

    await page.reload()
    await waitForBelowFoldHydration(page)

    // Aggregate votes_count_up is refreshed asynchronously by the vote-aggregation worker,
    // while the user's own election_votes choice persists synchronously across reload.
    await expect(trigger).toContainText('Vouch')

    const disavowResponse = page.waitForResponse(
      r =>
        r.request().method() === 'PUT' &&
        r.url().includes(`/api/v1/posts/${postId}/vote`) &&
        r.status() < 400,
    )
    await trigger.click()
    await voteChoice(page, 'score-vote', 'disavow').click()
    await disavowResponse

    await expect(trigger).toContainText('Disavow')
    await expect(page.getByTestId('vote-count-up').first()).toContainText('+0')

    await page.reload()
    await waitForBelowFoldHydration(page)

    await expect(trigger).toContainText('Disavow')
  })

  test('signed-out user sees review badges without separate star list and vote CTA routes to login', async ({
    page,
  }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/review/019c64e6-f720-7002-a002-000000000001')

    await expect(page.getByTestId('post-detail-type-badge-review')).toBeVisible()
    await expect(page.getByTestId('post-detail-heading')).toContainText(/Great travel card/)
    // Badge pills are TopicLabel anchors with data-pw='topic-label'
    await expect(page.getByTestId('topic-label').first()).toBeVisible()
    // The old detailed star list used role='img' per topic row — must not exist, even hidden.
    await expect(
      page.getByRole('img', { name: /out of 5 stars/, includeHidden: true }),
    ).toHaveCount(0)
    await expect(page.getByTestId('post-detail-tab-manage-tags')).toBeHidden()

    await page.getByTestId('score-vote-sign-in').first().click()
    await expect(page).toHaveURL(/\/login\?.*intent=vote/)
  })

  test('authenticated user can open Manage Tags tab on a category-tagged review and return to comments', async ({
    page,
  }) => {
    await navigateTo(page, '/review/019c64e6-f720-7002-a002-000000000001')
    await waitForBelowFoldHydration(page)

    await expect(page.getByTestId('post-detail-tab-comments')).toContainText(/Comments \(\d+\)/)

    await page.getByTestId('post-detail-tab-manage-tags').click()
    const manageTopicTab = page.getByTestId('manage-tags-tab-topic')
    await expect(manageTopicTab).toBeVisible()
    await manageTopicTab.click()

    await expect(page).toHaveURL(/\/review\/[^/]+\/tags\/topic$/)

    await page.getByTestId('post-detail-tab-comments').click()
    await expect(page).toHaveURL(/\/review\/[^/]+$/)
  })

  test('logged-in post pages show followed-user vote context and link to followed user', async ({
    page,
  }) => {
    const viewer = await withCleanUser(page)
    const fixture = await insertPersonalizedPostFixture(viewer)

    await navigateTo(page, `/discussion/${fixture.postId}`)

    const followContext = page.getByTestId('follow-context-card')
    const followedUserLinks = followContext.locator(`a[href="/user/${fixture.followedUsername}"]`)
    const unfollowedUserLinks = followContext.locator(
      `a[href="/user/${fixture.unfollowedUsername}"]`,
    )
    await expect(followContext).toBeVisible()
    await expect(followedUserLinks.first()).toBeVisible()
    await expect(unfollowedUserLinks).toHaveCount(0)
    await expect(page.getByTestId('review-referral-links-heading')).toHaveCount(0)

    await followedUserLinks.first().click()
    await expect(page).toHaveURL(new RegExp(`/user/${fixture.followedUsername}`))
  })

  for (const { type, segment, id, badgeType, contentTarget, contentRegex } of POST_TYPE_CASES) {
    test.describe(type, () => {
      test('displays detail page with byline below heading and Manage Tags menu', async ({
        page,
      }) => {
        await navigateTo(page, `/${segment}/${id}`)
        await waitForBelowFoldHydration(page)

        await expect(page).toHaveURL(`/${segment}/${id}`)
        await expect(page.getByTestId(`post-detail-type-badge-${badgeType}`)).toBeVisible()

        const heading = page.getByTestId('post-detail-heading')
        const byline = page.getByTestId('post-detail-byline').first()
        await expect(heading).toBeVisible()
        await expect(page.getByTestId(`post-detail-${contentTarget}`)).toContainText(contentRegex)
        await expect(byline).toBeVisible()

        const headingBox = await heading.boundingBox()
        const bylineBox = await byline.boundingBox()
        expect(headingBox).not.toBeNull()
        expect(bylineBox).not.toBeNull()
        expect(bylineBox!.y).toBeGreaterThanOrEqual(headingBox!.y + headingBox!.height)

        await page.getByTestId('post-detail-tab-manage-tags').click()
        await expect(page.getByTestId('manage-tags-tab-topic')).toBeVisible()
      })
    })
  }
})
