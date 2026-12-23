import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../helpers/hydration.mts'
import { test, expect, type Locator, type Page } from '../helpers/test.mts'
import { signInOnLoginPage } from '../helpers/sign-in-on-login-page.mts'
import { getAsideLocator } from '../helpers/aside-locator.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUser,
  createTestUserWithAge,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../backend/test-helpers/index.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'

/**
 * Verifies that signed-out CTAs (follow, join) send users to /login?next=...
 * and return them to the originating page after authentication where they can
 * immediately complete the action, and that unsafe external ?next= values fall
 * back safely after sign-in.
 */

test.describe('?next= return URL on signed-out CTAs', () => {
  test('topic list follow CTA returns to /topics after sign-in and allows following', async ({
    page,
  }) => {
    const user = await createTestUser()
    const email = requireTestValue(user.email_address, 'Expected test user email address')

    await navigateTo(page, '/topics')

    const firstCard = page.getByTestId('topic-card').first()
    await expect(firstCard).toBeVisible()
    const topicTitle = requireTestValue(
      (await firstCard.getByRole('heading', { level: 2 }).textContent())?.trim(),
      'Expected first topic card heading',
    )
    const targetCard = page
      .getByTestId('topic-card')
      .filter({ has: page.getByRole('heading', { level: 2, name: topicTitle, exact: true }) })
      .first()

    const followLink = targetCard.getByTestId('signed-out-follow-link')
    await expect(followLink).toBeVisible()
    await followLink.click()

    await expect(page).toHaveURL(/\/login\?next=%2Ftopics&intent=follow$/)
    await expect(page.getByText("Sign in to follow. We'll send you right back.")).toBeVisible()

    await signInOnLoginPage(page, email)
    await expect(page).toHaveURL('/topics')

    const followButton = targetCard.getByTestId('follow-button')
    await expect(followButton).toBeVisible()
    await expect(followButton).toHaveAttribute('aria-pressed', 'false')
    await expect(followButton).toBeEnabled()

    const followResponsePromise = page.waitForResponse(
      response =>
        /\/api\/v1\/bookmarks\/topic\/[^/]+\/follow$/.test(new URL(response.url()).pathname) &&
        response.request().method() === 'PUT',
    )
    await followButton.click()
    expect((await followResponsePromise).ok()).toBe(true)
    await expect(followButton).toHaveAttribute('aria-pressed', 'true')

    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(followButton).toHaveAttribute('aria-pressed', 'true')
  })

  test('community join CTA returns to community page after sign-in and allows joining', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const owner = await createTestUser()
    const joiner = await createTestUser()
    const joinerEmail = requireTestValue(joiner.email_address, 'Expected joiner email address')

    const community = await insertTestCommunity({
      createdById: owner.id,
      name: `Next Redirect Community ${suffix}`,
      slug: `pw-next-join-${suffix}`,
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: owner.id,
      role: 'owner',
    })

    await navigateTo(page, `/communities/${community.slug}`)

    const joinLink = page.getByTestId('join-button-signed-out')
    await expect(joinLink).toBeVisible()
    await joinLink.click()

    const encodedCommunityPath = encodeURIComponent(`/communities/${community.slug}`)
    await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodedCommunityPath}`))
    await expect(page.getByTestId('login-form-heading')).toBeVisible()

    await signInOnLoginPage(page, joinerEmail)
    await expect(page).toHaveURL(`/communities/${community.slug}`)

    const joinButton = page.getByTestId('community-join-button')
    await expect(joinButton).toBeVisible()

    const joinResponsePromise = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === `/api/v1/communities/${community.slug}/members` &&
        response.request().method() === 'POST',
    )
    await joinButton.click()
    expect((await joinResponsePromise).ok()).toBe(true)
    await expect(page.getByTestId('join-button-leave')).toBeVisible()

    await reloadPage(page)
    await expect(page.getByTestId('join-button-leave')).toBeVisible()
  })
})

test.describe('/login page — ?next= handling', () => {
  test('unsafe external ?next= falls back safely after sign-in', async ({ page }) => {
    const user = await createTestUser()
    const email = requireTestValue(user.email_address, 'Expected test user email address')

    // ast-grep-ignore: playwright-no-query-string-navigation -- adversarial external next query param cannot be produced by UI links
    await navigateTo(page, '/login?next=https%3A%2F%2Fevil.example.com')
    await expect(page.getByTestId('login-form-heading')).toBeVisible()

    await signInOnLoginPage(page, email)
    await expect(page).toHaveURL(/\/feed\/news/)
  })
})

test('signing in returns to the create page with its query', async ({ page }) => {
  const user = await createTestUser()
  const email = requireTestValue(user.email_address, 'Expected test user email address')
  const destination = '/experiences/create?template=credit_card'
  await navigateTo(page, destination)
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(destination)}`)
  await signInOnLoginPage(page, email)
  await expect(page).toHaveURL(destination)
})

const CARD_TOPIC = {
  id: '019c64e6-f710-74cb-b36d-130af8ff1067',
  name: 'Chase Sapphire Preferred',
}

async function signInThroughContributeLink(
  page: Page,
  contributeLink: Locator,
  createPath: string,
) {
  const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  const email = requireTestValue(user.email_address, 'Expected test user email address')
  const destination = `${createPath}?topic_id=${CARD_TOPIC.id}`

  await navigateTo(page, `/card/${CARD_TOPIC.id}/discussions`)
  await expect(contributeLink).toBeVisible()
  await contributeLink.click()
  await expect(page).toHaveURL(`/login?next=${encodeURIComponent(destination)}`)

  await signInOnLoginPage(page, email)
  await expect(page).toHaveURL(destination)
}

test.describe('topic page contribute links keep the topic through sign-in', () => {
  test('write a review', async ({ page }) => {
    const link = getAsideLocator(page, 'topic-actions-aside-write-review')
    await signInThroughContributeLink(page, link, '/reviews/create')
    await expect(page.getByTestId('topic-autocomplete-input').first()).toHaveValue(CARD_TOPIC.name)
  })

  test('share an experience', async ({ page }) => {
    const link = getAsideLocator(page, 'topic-actions-aside-share-experience')
    await signInThroughContributeLink(page, link, '/experiences/create')
    await expect(page.getByTestId('topic-autocomplete-input').first()).toHaveValue(CARD_TOPIC.name)
  })

  test('start a discussion', async ({ page }) => {
    const link = getAsideLocator(page, 'topic-actions-aside-start-discussion')
    await signInThroughContributeLink(page, link, '/discussions/create')
    await expect(page.getByTestId('topic-autocomplete-input').first()).toHaveValue(CARD_TOPIC.name)
  })
})
