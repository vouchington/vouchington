import { navigateTo } from '../../helpers/hydration.mts'
import { createTestUserDirect } from '../../../backend/test-helpers/entities/users-direct.mts'
import { createTestUsersDirect } from '../../../backend/test-helpers/entities/users-direct-batches.mts'
import {
  deleteOwnedHouseholdsForTestUser,
  insertTestHousehold,
  insertTestHouseholdInvitation,
} from '../../../backend/test-helpers/entities/households.mts'
import type { PrivateUser } from '../../../backend/services/users/types.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { test, expect, type Page } from '../../helpers/test.mts'

const INVITATION_PAGE_LIMIT = 25

async function createHouseholdUser(username: string): Promise<PrivateUser> {
  const user = await createTestUserDirect({ username })
  if (!user?.individual_id) throw new Error('Expected household test user to have an individual')
  await deleteOwnedHouseholdsForTestUser(user.id)
  return user
}

async function loginAndOpenHousehold(page: Page, user: PrivateUser) {
  await loginAsUser(page, user.id)
  await navigateTo(page, '/my/household')
}

test.describe('My Household pagination', () => {
  test('paginates received household invitations by clicking load more', async ({ page }) => {
    const suffix = randomSuffix()
    const invitee = await createHouseholdUser(`hh-invitee-pages-${suffix}`)
    const owners = await createTestUsersDirect(INVITATION_PAGE_LIMIT + 1)
    const households = await Promise.all(owners.map(owner => insertTestHousehold(owner.id)))
    await Promise.all(
      households.map(household =>
        insertTestHouseholdInvitation({
          householdId: household.id,
          invitedUserId: invitee.id,
          invitedById: household.owner_user_id,
        }),
      ),
    )

    await loginAndOpenHousehold(page, invitee)
    await expect(page.getByTestId('household-manager')).toBeVisible()
    await expect(page.getByTestId('household-members-retry')).toHaveCount(0)
    await expect(page.getByTestId('paginated-list-continuation')).toHaveCount(0)

    const received = page
      .getByTestId('household-invitations')
      .filter({ hasNot: page.getByTestId('household-invitation-form') })
    await expect(received.getByTestId('household-invitation-row')).toHaveCount(
      INVITATION_PAGE_LIMIT,
    )
    const loadMore = received.getByTestId('household-invitations-view-load-more')
    await expect(loadMore).toBeVisible()
    await expect(loadMore).toBeEnabled()

    const loadMoreResponse = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/my/household-invitations' &&
        new URL(response.url()).searchParams.has('after') &&
        response.request().method() === 'GET' &&
        response.status() === 200,
    )
    await loadMore.click()
    await loadMoreResponse

    await expect(received.getByTestId('household-invitation-row')).toHaveCount(
      INVITATION_PAGE_LIMIT + 1,
    )
    await expect(loadMore).toHaveCount(0)
  })

  test('paginates sent household invitations by clicking load more', async ({ page }) => {
    const suffix = randomSuffix()
    const owner = await createHouseholdUser(`hh-sent-pages-${suffix}`)
    const household = await insertTestHousehold(owner.id)
    const invitees = await createTestUsersDirect(INVITATION_PAGE_LIMIT + 1)
    await Promise.all(
      invitees.map(invitee =>
        insertTestHouseholdInvitation({
          householdId: household.id,
          invitedUserId: invitee.id,
          invitedById: owner.id,
        }),
      ),
    )

    await loginAndOpenHousehold(page, owner)
    await expect(page.getByTestId('household-manager')).toBeVisible()

    const sent = page
      .getByTestId('household-invitations')
      .filter({ has: page.getByTestId('household-invitation-form') })
    await expect(sent.getByTestId('household-invitation-row')).toHaveCount(INVITATION_PAGE_LIMIT)
    const loadMore = sent.getByTestId('household-invitations-view-load-more')
    await expect(loadMore).toBeVisible()
    await expect(loadMore).toBeEnabled()

    const loadMoreResponse = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === `/api/v1/households/${household.id}/invitations` &&
        new URL(response.url()).searchParams.has('after') &&
        response.request().method() === 'GET' &&
        response.status() === 200,
    )
    await loadMore.click()
    await loadMoreResponse

    await expect(sent.getByTestId('household-invitation-row')).toHaveCount(
      INVITATION_PAGE_LIMIT + 1,
    )
    await expect(loadMore).toHaveCount(0)
  })
})
