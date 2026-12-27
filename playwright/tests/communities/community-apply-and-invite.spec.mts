import { test, expect } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { navigateTo, reloadPage, waitForHydrated } from '../../helpers/hydration.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityInvite,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { insertQuestion } from '../../../backend/test-helpers/data-stores/psql/community-application-answer-schema.mts'

test('applies to a private community with a question and owner approves the application', async ({
  page,
  withMonitoredPage,
}) => {
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUser({ username: `pw-apply-owner-${suffix}` }),
    'Failed to create owner',
  )
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `pw-apply-form-${suffix}`,
    name: `PW Apply Form ${suffix}`,
    visibility: 'private',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })
  await insertQuestion(community.id)

  const applicant = await withCleanUser(page)
  await loginAsUser(page, applicant.id)
  await navigateTo(page, `/communities/${community.slug}/apply`)

  const questionInput = page.getByLabel('Question')
  await expect(questionInput).toBeEnabled()
  await questionInput.fill(`Why I want to join ${suffix}`)
  const messageInput = page.getByLabel('Message (optional)')
  await expect(messageInput).toBeEnabled()
  await messageInput.fill(`Application message ${suffix}`)

  const submitButton = page.getByTestId('application-form-submit-application')
  await expect(submitButton).toBeEnabled()
  const submitResponsePromise = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === `/api/v1/communities/${community.slug}/applications`,
  )
  await submitButton.click()
  const submitResponse = await submitResponsePromise
  expect(submitResponse.ok()).toBe(true)

  await expect(page).toHaveURL(`/communities/${community.slug}`)
  await expect(page.getByTestId('community-header-name')).toContainText(community.name)

  await withMonitoredPage(async ownerPage => {
    await loginAsUser(ownerPage, owner.id)
    await navigateTo(ownerPage, `/communities/${community.slug}/settings/applications`)

    await expect(ownerPage.getByTestId('page-content-wrapper')).toContainText(
      `Application message ${suffix}`,
    )
    const approveButton = ownerPage.getByTestId('application-review-approve')
    await expect(approveButton).toBeVisible()

    const approveResponsePromise = ownerPage.waitForResponse(
      response =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname.startsWith(
          `/api/v1/communities/${community.slug}/applications/`,
        ),
    )
    await approveButton.click()
    const approveResponse = await approveResponsePromise
    expect(approveResponse.ok()).toBe(true)

    await expect(ownerPage.getByTestId('application-review-approve')).toHaveCount(0)
  })
})

test('accepts a community invite and joins as a member', async ({ page }) => {
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUser({ username: `pw-invite-owner-${suffix}` }),
    'Failed to create owner',
  )
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `pw-invite-${suffix}`,
    name: `PW Invite ${suffix}`,
    visibility: 'private',
  })
  await insertTestCommunityMember({
    communityId: community.id,
    userId: owner.id,
    role: 'owner',
  })
  const invitee = requireTestValue(
    await createTestUser({ username: `pw-invitee-${suffix}` }),
    'Failed to create invitee',
  )
  const invite = await insertTestCommunityInvite({
    communityId: community.id,
    invitedById: owner.id,
    invitedUserId: invitee.id,
  })

  await loginAsUser(page, invitee.id)
  await navigateTo(page, `/communities/invite/${invite.code}`)

  await expect(page.getByText(`You’re invited to join ${community.name}.`)).toBeVisible()
  const redeemButton = page.getByTestId('invite-redemption-redeem')
  await expect(redeemButton).toBeEnabled()

  const redeemResponsePromise = page.waitForResponse(
    response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/v1/communities/invite-redemptions',
  )
  await redeemButton.click()
  const redeemResponse = await redeemResponsePromise
  expect(redeemResponse.ok()).toBe(true)

  await expect(page).toHaveURL(`/communities/${community.id}`)
  await expect(page.getByTestId('community-header-name')).toContainText(community.name)

  await reloadPage(page)
  await expect(page.getByTestId('community-header-name')).toContainText(community.name)
})

test('a username invite opens from notifications and joins the private community', async ({
  page,
  withMonitoredPage,
}) => {
  const owner = await withCleanUser(page)
  const suffix = randomSuffix()
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `pw-notice-${suffix}`,
    name: `Gardeners ${suffix}`,
    visibility: 'private',
  })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const recipient = await createTestUser({ username: `pw-notice-user-${suffix}` })
  await navigateTo(page, `/communities/${community.slug}/settings/invites`)
  await page.getByLabel('Or username').fill(recipient.username!)
  await page.getByTestId('community-invites-send-button').click()
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible()
  await withMonitoredPage(async recipientPage => {
    await loginAsUser(recipientPage, recipient.id)
    await navigateTo(recipientPage, '/my/notifications')
    await recipientPage.getByText(`${owner.username} invited you to join ${community.name}`).click()
    await expect(recipientPage.getByRole('button', { name: 'Decline' })).toBeVisible()
    await waitForHydrated(recipientPage)
    const accepted = recipientPage.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/v1/communities/invite-decisions',
    )
    await recipientPage.getByTestId('invite-redemption-redeem').click()
    expect((await accepted).status()).toBe(200)
    await expect(recipientPage.getByTestId('community-header-name')).toContainText(community.name)
  })
})

test.describe('invalid invite error handling', () => {
  test.use({ allowErrorToasts: 'invalid invite code displays an error toast' })

  test('keeps user on invite page when redeeming an unknown code', async ({ page }) => {
    const suffix = randomSuffix()
    await withCleanUser(page)
    const invitePath = `/communities/invite/does-not-exist-${suffix}`
    await navigateTo(page, invitePath)

    const redeemButton = page.getByTestId('invite-redemption-redeem')
    await expect(redeemButton).toBeEnabled()

    const redeemResponsePromise = page.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/v1/communities/invite-redemptions',
    )
    await redeemButton.click()
    const redeemResponse = await redeemResponsePromise
    expect(redeemResponse.status()).toBe(404)

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Invite not found or has expired' }),
    ).toBeVisible()
    await expect(page).toHaveURL(invitePath)
    await expect(redeemButton).toBeVisible()
    await expect(redeemButton).toBeEnabled()
  })
})

test('a long unbroken community name does not widen the application page at 320px', async ({
  page,
}) => {
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUser({ username: `pw-apply-wide-${suffix}` }),
    'Failed to create owner',
  )
  const name = suffix.padStart(100, 'W')
  const community = await insertTestCommunity({
    createdById: owner.id,
    slug: `pw-apply-wide-${suffix}`,
    name,
    visibility: 'private',
  })

  const applicant = await withCleanUser(page)
  await loginAsUser(page, applicant.id)
  await page.setViewportSize({ width: 320, height: 568 })
  await navigateTo(page, `/communities/${community.slug}/apply`)

  // The heading has no wrapping class, so this covers the default on `body`.
  await expect(page.getByRole('heading', { level: 1 })).toContainText(name)
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320)
})
