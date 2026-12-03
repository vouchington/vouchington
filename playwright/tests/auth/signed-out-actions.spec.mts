import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { signInOnLoginPage } from '../../helpers/sign-in-on-login-page.mts'
import { chooseVote, voteChoice, voteTrigger } from '../../helpers/semantic-vote.mts'
import { getAsideLocator } from '../../helpers/aside-locator.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import { searchNews } from '../../helpers/search-news.mts'
import { captureSignedOutNetworkAndConsole } from '../../helpers/route-sweep/index.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUser,
  createTestUserWithAge,
  insertTestPost,
} from '../../../backend/test-helpers/index.mts'

const DISCUSSION_ID = '019c64e6-f720-7001-a001-000000000001'
const VOTE_CUE = "Sign in to cast your vote. We'll send you right back."
const FOLLOW_CUE = "Sign in to follow. We'll send you right back."

// Policy: signed-out action CTAs link to /login with next + intent, and signing in returns
// to the originating page where the real action succeeds. See SIGNED_OUT_ACTIONS.md.

async function newUser(options?: { ageMs?: number; username?: string }) {
  const user =
    options?.ageMs !== undefined
      ? await createTestUserWithAge(options.ageMs)
      : await createTestUser(options?.username ? { username: options.username } : undefined)
  return { ...user, email: requireTestValue(user.email_address, 'User must have an email') }
}

function waitForApiResponse(page: Page, pathPattern: RegExp, method: 'POST' | 'PUT') {
  return page.waitForResponse(
    response =>
      pathPattern.test(new URL(response.url()).pathname) && response.request().method() === method,
  )
}

test.describe('Signed-out user action buttons', () => {
  test.describe('post (discussion)', () => {
    test('vote CTA routes through login (?intent=vote) and casts a vote', async ({ page }) => {
      const { email } = await newUser({ ageMs: CONTRIBUTING_USER_AGE_MS })
      await navigateTo(page, `/discussion/${DISCUSSION_ID}`)
      const signInLink = page.getByTestId('score-vote-sign-in').first()
      await expect(page.getByTestId('score-vote-sign-in')).toHaveCount(1)
      await expect(signInLink).toBeVisible()
      await expect(voteTrigger(page, 'score-vote')).toHaveCount(0)
      await expect(page.getByTestId('hide-button')).toHaveCount(0)
      await expect(page.getByTestId('entity-bookmark-button')).toHaveCount(0)
      await signInLink.click()
      await expect(page).toHaveURL(/\/login\?next=%2Fdiscussion%2F.+&intent=vote$/)
      await expect(page.getByText(VOTE_CUE)).toBeVisible()
      await signInOnLoginPage(page, email)
      await expect(page).toHaveURL(`/discussion/${DISCUSSION_ID}`)
      const trigger = voteTrigger(page, 'score-vote').first()
      await expect(trigger).toBeVisible()
      const voteResponse = waitForApiResponse(page, /\/api\/v1\/posts\/[^/]+\/vote$/, 'PUT')
      await chooseVote(page, 'score-vote', 'vouch')
      expect((await voteResponse).ok()).toBe(true)
      await expect(trigger).toContainText('Vouch')
      await reloadPage(page)
      await waitForBelowFoldHydration(page)
      await expect(trigger).toContainText('Vouch')
    })

    test('comment CTA routes through login (?intent=comment) and submits a comment', async ({
      page,
    }) => {
      const suffix = randomSuffix()
      const user = await newUser({ ageMs: CONTRIBUTING_USER_AGE_MS })
      const postId = await insertTestPost({
        title: `Signed-out Comment Flow ${suffix}`,
        slug: `pw-so-comment-${suffix}`,
        createdById: user.id,
        markdown: 'Post for signed-out comment click-through.',
        postType: 'discussion',
      })
      await navigateTo(page, `/discussion/${postId}`)
      const commentSignInLink = page.getByTestId('comment-sign-in-link')
      await expect(commentSignInLink).toBeVisible()
      await expect(page.getByTestId('root-comment-textarea')).toHaveCount(0)
      await commentSignInLink.click()
      await expect(page).toHaveURL(/\/login\?next=%2Fdiscussion%2F.+&intent=comment$/)
      await expect(page.getByTestId('login-form-heading')).toBeVisible()
      await signInOnLoginPage(page, user.email)
      await expect(page).toHaveURL(`/discussion/${postId}`)
      const textarea = page.getByTestId('root-comment-textarea')
      await expect(textarea).toBeVisible()
      const commentText = `Signed-out click-through comment ${suffix}`
      await textarea.pressSequentially(commentText)
      const commentResponse = waitForApiResponse(page, /^\/api\/v1\/posts$/, 'POST')
      await page.getByTestId('comment-reply-submit').first().click()
      expect((await commentResponse).ok()).toBe(true)
      const submittedComment = page
        .getByTestId('comment-node-content')
        .filter({ hasText: commentText })
      await expect(submittedComment).toBeVisible()
      await reloadPage(page)
      await waitForBelowFoldHydration(page)
      await expect(submittedComment).toBeVisible()
    })
  })

  test.describe('topic detail', () => {
    test('follow CTA routes through login (?intent=follow) and follows topic', async ({ page }) => {
      const suffix = randomSuffix()
      const { email } = await newUser()
      const topic = await insertTestTopic(
        `Signed-out Follow Topic ${suffix}`,
        `pw-so-follow-topic-${suffix}`,
      )
      await navigateTo(page, `/topic/${topic.id}/posts`)
      const followLink = page.getByTestId('signed-out-follow-link').first()
      await expect(followLink).toBeVisible()
      await expect(page.getByTestId('entity-bookmark-button')).toHaveCount(0)
      await followLink.click()
      await expect(page).toHaveURL(/\/login\?next=%2Ftopic%2F.+%2Fposts&intent=follow$/)
      await expect(page.getByText(FOLLOW_CUE)).toBeVisible()
      await signInOnLoginPage(page, email)
      await expect(page).toHaveURL(`/topic/${topic.id}/posts`)
      const followButton = page.getByTestId('follow-button').first()
      await expect(followButton).toBeVisible()
      await expect(followButton).toHaveAttribute('aria-pressed', 'false')
      const followResponse = waitForApiResponse(
        page,
        /\/api\/v1\/bookmarks\/topic\/[^/]+\/follow$/,
        'PUT',
      )
      await followButton.click()
      expect((await followResponse).ok()).toBe(true)
      await expect(followButton).toHaveAttribute('aria-pressed', 'true')
      await reloadPage(page)
      await expect(followButton).toHaveAttribute('aria-pressed', 'true')
    })

    test('mute CTA routes through login (?intent=mute) and mutes topic', async ({ page }) => {
      const suffix = randomSuffix()
      const { email } = await newUser()
      const topic = await insertTestTopic(
        `Signed-out Mute Topic ${suffix}`,
        `pw-so-mute-topic-${suffix}`,
      )
      await navigateTo(page, `/topic/${topic.id}/posts`)
      const muteLoginLink = getAsideLocator(page, 'topic-mute-login-link')
      await expect(muteLoginLink).toBeVisible()
      await muteLoginLink.click()
      await expect(page).toHaveURL(/\/login\?next=%2Ftopic%2F.+%2Fposts&intent=mute$/)
      await expect(page.getByTestId('login-form-heading')).toBeVisible()
      await signInOnLoginPage(page, email)
      await expect(page).toHaveURL(`/topic/${topic.id}/posts`)
      const muteButton = getAsideLocator(page, 'entity-bookmark-button')
      await expect(muteButton).toBeVisible()
      await expect(muteButton).toHaveAttribute('aria-pressed', 'false')
      const muteResponse = waitForApiResponse(
        page,
        /\/api\/v1\/bookmarks\/topic\/[^/]+\/mute$/,
        'PUT',
      )
      await muteButton.click()
      expect((await muteResponse).ok()).toBe(true)
      await expect(muteButton).toHaveAttribute('aria-pressed', 'true')
      await reloadPage(page)
      await expect(muteButton).toHaveAttribute('aria-pressed', 'true')
    })
  })

  test.describe('user profile', () => {
    test('follow CTA routes through login (?intent=follow) and follows user', async ({ page }) => {
      const suffix = randomSuffix()
      const actor = await newUser()
      const target = await newUser({ username: `pw-so-target-${suffix}` })
      const targetUsername = requireTestValue(target.username, 'Target user must have a username')
      await navigateTo(page, `/user/${targetUsername}`)
      const followLink = page.getByTestId('signed-out-follow-link').first()
      await expect(followLink).toBeVisible()
      await expect(page.getByTestId('user-profile-subscribe-posts-button')).toHaveCount(0)
      await followLink.click()
      await expect(page).toHaveURL(/\/login\?next=%2Fuser%2F.+&intent=follow$/)
      await expect(page.getByText(FOLLOW_CUE)).toBeVisible()
      await signInOnLoginPage(page, actor.email)
      await expect(page).toHaveURL(`/user/${targetUsername}`)
      const followButton = page.getByTestId('follow-button').first()
      await expect(followButton).toBeVisible()
      await expect(followButton).toHaveAttribute('aria-pressed', 'false')
      const followResponse = waitForApiResponse(
        page,
        /\/api\/v1\/bookmarks\/user\/[^/]+\/follow$/,
        'PUT',
      )
      await followButton.click()
      expect((await followResponse).ok()).toBe(true)
      await expect(followButton).toHaveAttribute('aria-pressed', 'true')
      await reloadPage(page)
      await expect(followButton).toHaveAttribute('aria-pressed', 'true')
    })
  })

  test.describe('news feed (RSS feed items)', () => {
    test('vote CTA routes through login (?intent=vote) and casts a vote', async ({ page }) => {
      const { email } = await newUser({ ageMs: CONTRIBUTING_USER_AGE_MS })
      await navigateTo(page, '/news')
      await expect(page.getByTestId('hide-button')).toHaveCount(0)
      await expect(page.getByTestId('entity-bookmark-button')).toHaveCount(0)
      const voteLinks = page.getByTestId('news-item-vote-sign-in')
      await expect(voteLinks).not.toHaveCount(0)
      await expect(voteLinks.first()).toBeVisible()
      await voteLinks.first().click()
      await expect(page).toHaveURL(/\/login\?next=%2Fnews&intent=vote$/)
      await expect(page.getByText(VOTE_CUE)).toBeVisible()
      await signInOnLoginPage(page, email)
      await expect(page).toHaveURL('/news')
      // Filter to the seeded story so concurrent /news inserts cannot push it off page 1 before reload.
      await searchNews(page, '#test-news-source Playwright Modal Story Primary')
      const newsCard = page
        .getByTestId('news-item-card')
        .filter({ hasText: 'Playwright Modal Story Primary' })
        .first()
      await expect(newsCard).toBeVisible()
      const trigger = voteTrigger(newsCard, 'news-item-vote')
      await expect(trigger).toBeVisible()
      const voteResponse = waitForApiResponse(
        page,
        /\/api\/v1\/rss-feed-items\/[^/]+\/vote$/,
        'PUT',
      )
      await trigger.click()
      await voteChoice(page, 'news-item-vote', 'vouch').click()
      expect((await voteResponse).ok()).toBe(true)
      await expect(trigger).toContainText('Vouch')
      await reloadPage(page)
      await waitForBelowFoldHydration(page)
      await expect(trigger).toContainText('Vouch')
    })
  })

  test.describe('plans', () => {
    test('subscribe CTA routes through login (?intent=subscribe) and shows subscribe button', async ({
      page,
    }) => {
      const { email } = await newUser()
      await setFeatureFlags(page, { memberships: true, membershipStripeBilling: true })
      await navigateTo(page, '/plans')
      const subscribeLink = page.getByTestId('subscribe-to-plus-button')
      await expect(subscribeLink).toBeVisible()
      await subscribeLink.click()
      await expect(page).toHaveURL(/\/login\?next=%2Fplans&intent=subscribe$/)
      await expect(page.getByTestId('login-form-heading')).toBeVisible()
      await signInOnLoginPage(page, email)
      await expect(page).toHaveURL('/plans')
      const subscribeButton = page.getByRole('button', { name: /subscribe to plus/i })
      await expect(subscribeButton).toBeVisible()
      await expect(subscribeButton).toBeEnabled()
      await expect(page.getByRole('link', { name: /subscribe to plus/i })).toHaveCount(0)
    })
  })

  test.describe('signed-out pages network and console hygiene', () => {
    for (const routePath of ['/', '/communities', '/discussions'] as const) {
      test.describe(routePath, () => {
        test(
          'makes no /api/v1/my/* requests or 401 console errors',
          { tag: '@smoke' },
          async ({ page }) => {
            const capture = captureSignedOutNetworkAndConsole(page)
            try {
              await navigateTo(page, routePath)
              await expect(page.locator('main')).toBeVisible()
              await expect(page.locator('main').getByRole('heading', { level: 1 })).toBeVisible()
              await expect(page.getByTestId('navbar-signin-link')).toBeVisible()
              expect(capture.myApiRequests).toStrictEqual([])
              expect(capture.unauthorizedResponses).toStrictEqual([])
              expect(capture.unauthorizedConsoleErrors).toStrictEqual([])
            } finally {
              capture.dispose()
            }
          },
        )
      })
    }
  })
})
