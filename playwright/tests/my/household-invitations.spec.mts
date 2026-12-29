import { navigateTo, reloadPage, waitForHydrated } from '../../helpers/hydration.mts'
import {
  createHouseholdInvitation,
  revokeHouseholdInvitation,
} from '../../../backend/services/individuals-households/household-invitations/invitations.mts'
import { createTestUserDirect } from '../../../backend/test-helpers/entities/users-direct.mts'
import {
  insertTestHousehold,
  insertTestHouseholdInvitation,
} from '../../../backend/test-helpers/entities/households.mts'
import type { PrivateUser } from '../../../backend/services/users/types.mts'
import { decideHouseholdInvitation } from '../../../backend/services/individuals-households/household-invitations/decision.mts'
import { MOBILE_VIEWPORTS, randomSuffix, requireTestValue } from '@vouchington/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { test, expect } from '../../helpers/test.mts'

let fixture: {
  owner: PrivateUser
  invitee: PrivateUser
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
    owner,
    invitee,
    ownerId: owner.id,
    ownerUsername: owner.username!,
    inviteeId: invitee.id,
    inviteeUsername,
    householdId: household.id,
    relationship: '😀'.repeat(64),
  }
})

test.describe('French household owner', () => {
  test.use({ locale: 'fr' })

  test('owner invites a nonmember and revokes the pending invitation', async ({
    withMonitoredPage,
    page,
  }) => {
    const { ownerId, ownerUsername, inviteeId, inviteeUsername, householdId, relationship } =
      fixture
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
    await expect(page.getByText('Invitation envoyée.', { exact: true })).toBeVisible()
    const row = sent.getByTestId('household-invitation-row')
    await expect(row).toHaveCount(1)
    await expect(row).toContainText(`Invitation pour @${inviteeUsername}`)
    await expect(row.getByTestId('household-invitation-message-user-link')).toBeVisible()
    await expect(row.getByTestId('household-invitations-view-revoke-invitation')).toBeVisible()
    await expect(row).toContainText(relationship)
    await expect(page.locator('body')).not.toContainText(/[0-9a-f]{8}-[0-9a-f]{4}-/)

    await withMonitoredPage(async inviteePage => {
      await loginAsUser(inviteePage, inviteeId)
      await navigateTo(inviteePage, '/my/household')
      const received = inviteePage
        .getByTestId('household-invitations')
        .filter({ hasNot: inviteePage.getByTestId('household-invitation-form') })
      await expect(received.getByTestId('household-invitation-row')).toContainText(
        `Invitation de @${ownerUsername}`,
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
    await expect(sent).toContainText('Aucune invitation en attente.')
  })
})

test.describe('the household changes while an invitation is drafted', () => {
  test.use({
    locale: 'fr',
    allowErrorToasts: 'The invitation cannot be applied to the current household',
  })

  test('keeps the relationship when a pending invitation differs, then respects a membership change', async ({
    page,
  }) => {
    const { owner, householdId, inviteeId, inviteeUsername } = fixture
    await loginAsUser(page, owner.id)
    await navigateTo(page, '/my/household')
    const username = page.getByTestId('household-invitation-user')
    await expect(username).toBeEnabled()
    await username.pressSequentially(inviteeUsername)
    await page.getByRole('option').filter({ hasText: inviteeUsername }).click()
    const field = page.getByTestId('household-invitation-relationship')
    await field.pressSequentially('Famille')
    const { invitation } = await createHouseholdInvitation(owner, householdId, {
      user: inviteeId,
      relationship: 'Amis',
    })
    const send = page.getByTestId('household-invitations-view-send-invitation')
    await send.click()
    await expect(
      page.getByText(
        'Une invitation est déjà en attente. Révoquez-la avant d’en envoyer une avec un autre lien de parenté.',
      ),
    ).toBeVisible()
    await expect(field).toHaveValue('Famille')
    await expect(page.getByTestId('household-invitation-row')).toContainText('Amis')
    await decideHouseholdInvitation(fixture.invitee, invitation.id, 'accept')
    await send.click()
    await expect(page.getByText('Cette personne fait déjà partie du foyer.')).toBeVisible()
    await expect(field).toHaveValue('Famille')
    await reloadPage(page)
    await expect(page.getByTestId('household-invitation-row')).toHaveCount(0)
    await expect(
      page.getByTestId('household-member-row').filter({ hasText: inviteeUsername }),
    ).toContainText('Amis')
  })
})

test('the invitation search excludes the owner', async ({ page }) => {
  await loginAsUser(page, fixture.ownerId)
  await navigateTo(page, '/my/household')
  const username = page.getByTestId('household-invitation-user')
  await expect(username).toBeEnabled()
  // A prior result distinguishes a completed empty search from the initial debounce.
  await username.pressSequentially(fixture.inviteeUsername)
  await expect(page.getByRole('option').filter({ hasText: fixture.inviteeUsername })).toBeVisible()
  await username.selectText()
  await username.pressSequentially(fixture.ownerUsername)
  await expect(username).toHaveValue(fixture.ownerUsername)
  await expect(page.getByText('No users found.', { exact: true })).toBeVisible()
  await expect(page.getByTestId('household-invitations-view-send-invitation')).toBeDisabled()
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

test('invitee accepts from the notice on a phone and both people see the membership', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, inviteeId, inviteeUsername, householdId } = fixture
  await createHouseholdInvitation(owner, householdId, { user: inviteeId, relationship: 'Sibling' })
  await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
  await loginAsUser(page, inviteeId)
  await navigateTo(page, '/my/notifications')
  await page.getByTestId('notification-row-open-full').click()
  await expect(page).toHaveURL('/my/household')
  // The notice opens the page with a full load, so its buttons need their handlers first.
  await waitForHydrated(page)

  await page.getByTestId('household-invitations-view-accept').click()
  await expect(page.getByTestId('household-invitation-row')).toHaveCount(0)
  const memberRow = page.getByTestId('household-member-row').filter({ hasText: 'Sibling' })
  await expect(memberRow).toContainText(`@${inviteeUsername}`)
  await reloadPage(page)
  await expect(memberRow).toContainText(`@${inviteeUsername}`)
  await expect(page.getByTestId('household-invitation-row')).toHaveCount(0)

  await withMonitoredPage(async ownerPage => {
    await loginAsUser(ownerPage, owner.id)
    await navigateTo(ownerPage, '/my/household')
    await expect(
      ownerPage.getByTestId('household-member-row').filter({ hasText: 'Sibling' }),
    ).toContainText(`@${inviteeUsername}`)
    await expect(ownerPage.getByTestId('household-invitation-row')).toHaveCount(0)
  })
})

test.describe('An invitation revoked while the invitee reads it', () => {
  test.use({
    locale: 'es',
    allowErrorToasts: 'The invitee is told that the invitation is gone',
  })

  test('leaves the list with a translated reason', async ({ page }) => {
    const { owner, inviteeId, householdId } = fixture
    const { invitation } = await createHouseholdInvitation(owner, householdId, { user: inviteeId })
    await loginAsUser(page, inviteeId)
    await navigateTo(page, '/my/household')
    const row = page.getByTestId('household-invitation-row')
    await expect(row).toBeVisible()
    await revokeHouseholdInvitation(owner, householdId, invitation.id)

    await row.getByTestId('household-invitations-view-accept').click()

    await expect(page.getByText('Esta invitación ya se respondió o se canceló.')).toBeVisible()
    await expect(row).toHaveCount(0)
  })
})
