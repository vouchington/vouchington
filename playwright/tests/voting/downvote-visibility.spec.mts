import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { signInOnLoginPage } from '../../helpers/sign-in-on-login-page.mts'
import { chooseVote, voteDownCount, voteTrigger } from '../../helpers/semantic-vote.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestPost,
  setPostVotesCountForTest,
} from '../../../backend/test-helpers/index.mts'
import { createTestMembership } from '../../../backend/test-helpers/entities/memberships.mts'

// Uses seed data:
// - Discussion: '019c64e6-f720-7001-a001-000000000001'
// Downvote count visibility applies to posts (UGC) only: all signed-in users can cast downvotes,
// but only paid members and admins see downvote counts in post API responses.
// Non-UGC content (topics, hostnames, RSS feed items) shows downvote counts to all users.

const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'
const DISCUSSION_ID = '019c64e6-f720-7001-a001-000000000001'

test.describe('Downvote Visibility by Membership Tier', () => {
  test('signed-out user clicks vote CTA through login and casts a disavow vote with downvote count hidden', async ({
    page,
  }) => {
    const freeUser = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const email = requireTestValue(
      freeUser.email_address,
      'Expected free contributor email address',
    )

    await navigateTo(page, `/discussion/${DISCUSSION_ID}`)

    const signInLink = page.getByTestId('score-vote-sign-in').first()
    await expect(signInLink).toBeVisible()
    await expect(voteTrigger(page, 'score-vote')).toHaveCount(0)
    await expect(page.getByTestId('score-vote').first().getByTestId('vote-count-down')).toHaveCount(
      0,
    )

    await signInLink.click()

    await expect(page).toHaveURL(/\/login\?next=%2Fdiscussion%2F.+&intent=vote$/)
    await expect(
      page.getByText("Sign in to cast your vote. We'll send you right back."),
    ).toBeVisible()

    await signInOnLoginPage(page, email)

    await expect(page).toHaveURL(`/discussion/${DISCUSSION_ID}`)

    const trigger = voteTrigger(page, 'score-vote').first()
    await expect(trigger).toBeVisible()
    await expect(voteDownCount(page, 'score-vote').first()).toHaveCount(0)

    const voteResponse = page.waitForResponse(
      response =>
        /\/api\/v1\/posts\/[^/]+\/vote$/.test(new URL(response.url()).pathname) &&
        response.request().method() === 'PUT',
    )
    await chooseVote(page, 'score-vote', 'disavow')
    expect((await voteResponse).ok()).toBe(true)
    await expect(trigger).toContainText('Disavow')

    await reloadPage(page)
    await waitForBelowFoldHydration(page)

    await expect(trigger).toContainText('Disavow')
    await expect(voteDownCount(page, 'score-vote').first()).toHaveCount(0)
  })

  test('free member gains downvote count visibility after Plus activation and keeps it after voting', async ({
    page,
  }) => {
    const plusUser = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    // Counts are hidden while zero, so seed existing votes to prove the tier contract.
    const suffix = randomSuffix()
    const postId = await insertTestPost({
      title: `Downvote Visibility ${suffix}`,
      slug: `pw-downvote-visibility-${suffix}`,
      createdById: TEST_USER_ID,
      markdown: 'Downvote visibility test body.',
      postType: 'discussion',
    })
    await setPostVotesCountForTest({ postId, up: 2, down: 1 })
    await loginAsUser(page, plusUser.id)

    await navigateTo(page, `/discussion/${postId}`)

    const trigger = voteTrigger(page, 'score-vote').first()
    const downCount = voteDownCount(page, 'score-vote').first()
    await expect(trigger).toBeVisible()
    await expect(downCount).toHaveCount(0)

    await createTestMembership({ user_id: plusUser.id, plan: 'plus' })
    await reloadPage(page)
    await expect(downCount).toBeVisible()

    const voteResponse = page.waitForResponse(
      response =>
        /\/api\/v1\/posts\/[^/]+\/vote$/.test(new URL(response.url()).pathname) &&
        response.request().method() === 'PUT',
    )
    await chooseVote(page, 'score-vote', 'disavow')
    expect((await voteResponse).ok()).toBe(true)
    await expect(trigger).toContainText('Disavow')
    await expect(downCount).toBeVisible()
    await expect(downCount).toContainText(/−[1-9]\d*/)

    await reloadPage(page)
    await waitForBelowFoldHydration(page)

    await expect(trigger).toContainText('Disavow')
    await expect(downCount).toBeVisible()
  })
})
