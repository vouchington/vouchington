import { test, expect, withMonitoredPage } from '../../helpers/test.mts'
import { loginAsMfaUser, loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityInvite,
  insertTestCommunityMember,
} from '../../../backend/test-helpers/index.mts'
import { insertQuestion } from '../../../backend/test-helpers/data-stores/psql/community-application-answer-schema.mts'

test('applies to a private community with a question and owner approves the application', async ({
  page,
  browser,
}, testInfo) => {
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

  // Staff can view a private community before applying (GET /api/v1/communities/:slug returns
  // 404 to non-member non-applicants; mirrors community-test-ids.spec.mts).
  const staffApplicant = await withCleanUser(page, { administrator: true })
  await loginAsMfaUser(page, staffApplicant.id)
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

  await withMonitoredPage(browser, testInfo, async ownerPage => {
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
