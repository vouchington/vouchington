import { navigateTo } from '../../helpers/hydration.mts'
import { createTestUserDirect } from '../../../backend/test-helpers/entities/users-direct.mts'
import {
  insertTestHousehold,
  insertTestHouseholdInvitation,
} from '../../../backend/test-helpers/entities/households.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { test, expect, withMonitoredPage } from '../../helpers/test.mts'

let fixture: {
  ownerId: string
  ownerUsername: string
  inviteeId: string
  inviteeUsername: string
  householdId: string
  relationship: string
}

test.beforeEach(async () => {
  const suffix = randomSuffix()
  const owner = requireTestValue(
    await createTestUserDirect({ username: `hh-invite-owner-${suffix}` }),
    'Expected household owner',
  )
  const inviteeUsername = `hh-invitee-${suffix}`
  const invitee = requireTestValue(
    await createTestUserDirect({ username: inviteeUsername }),
    'Expected household invitee',
  )
  const household = await insertTestHousehold(owner.id)
  fixture = {
    ownerId: owner.id,
    ownerUsername: owner.username!,
    inviteeId: invitee.id,
    inviteeUsername,
    householdId: household.id,
    relationship: '😀'.repeat(64),
  }
})

test('owner invites an existing user and revokes the pending invitation', async ({
  browser,
  page,
}, testInfo) => {
  const { ownerId, ownerUsername, inviteeId, inviteeUsername, householdId, relationship } = fixture
  await loginAsUser(page, ownerId)
  await navigateTo(page, '/my/household')
  await expect(page.getByTestId('household-manager')).toBeVisible()

  const sent = page
    .getByTestId('household-invitations')
    .filter({ has: page.getByTestId('household-invitation-form') })
  const form = sent.getByTestId('household-invitation-form')
  await expect(form).toBeVisible()
  await expect(form.getByTestId('household-invitations-view-send-invitation')).toBeVisible()
  const username = form.getByTestId('household-invitation-user')
  await expect(username).toBeEnabled()
  await expect(username).toHaveValue('')
  await username.pressSequentially(inviteeUsername)
  await page.getByRole('listbox').getByRole('option').filter({ hasText: inviteeUsername }).click()
  await form.getByTestId('household-invitation-relationship').fill(relationship)
  await expect(form.getByTestId('household-invitation-relationship')).toHaveValue(relationship)

  const createResponse = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === `/api/v1/households/${householdId}/invitations` &&
      response.request().method() === 'POST',
  )
  await form.getByRole('button').click()
  expect((await createResponse).status()).toBe(201)
  const row = sent.getByTestId('household-invitation-row')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(`@${inviteeUsername}`)
  await expect(row.getByTestId('household-invitation-message-user-link')).toBeVisible()
  await expect(row.getByTestId('household-invitations-view-revoke-invitation')).toBeVisible()
  await expect(row).toContainText(relationship)
  await expect(page.locator('body')).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/)

  await withMonitoredPage(browser, testInfo, async inviteePage => {
    await loginAsUser(inviteePage, inviteeId)
    await navigateTo(inviteePage, '/my/household')
    const received = inviteePage
      .getByTestId('household-invitations')
      .filter({ hasNot: inviteePage.getByTestId('household-invitation-form') })
    await expect(received.getByTestId('household-invitation-row')).toContainText(
      `Invited by @${ownerUsername}`,
    )
    await expect(received.getByTestId('household-invitations-view-accept')).toBeVisible()
    await expect(received.getByTestId('household-invitations-view-decline')).toBeVisible()
    await expect(inviteePage.locator('body')).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/)
  })

  await expect(row).toHaveCount(1)

  const revokeResponse = page.waitForResponse(
    response =>
      new URL(response.url()).pathname.startsWith(
        `/api/v1/households/${householdId}/invitations/`,
      ) && response.request().method() === 'DELETE',
  )
  await row.getByRole('button').click()
  expect((await revokeResponse).status()).toBe(204)
  await expect(row).toHaveCount(0)
  await expect(sent).toContainText('No pending invitations.')
})

test('invitee with many received invitations sees a load-more control', async ({ page }) => {
  const { inviteeId } = fixture
  // An owner holds at most two households, so each invitation comes from its own owner.
  const suffix = randomSuffix()
  const owners = await Promise.all(
    Array.from({ length: 26 }, (_, index) =>
      createTestUserDirect({ username: `hh-many-owner-${index}-${suffix}` }),
    ),
  )
  const households = await Promise.all(owners.map(owner => insertTestHousehold(owner!.id)))
  await Promise.all(
    households.map(household =>
      insertTestHouseholdInvitation({
        householdId: household.id,
        invitedUserId: inviteeId,
        invitedById: household.owner_user_id,
      }),
    ),
  )

  await loginAsUser(page, inviteeId)
  await navigateTo(page, '/my/household')

  await expect(page.getByTestId('household-invitations-view-load-more')).toBeVisible()
})
