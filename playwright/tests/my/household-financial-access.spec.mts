import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import {
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
} from '../../../backend/test-helpers/index.mts'
import {
  deleteOwnedHouseholdsForTestUser,
  insertTestHousehold,
  insertTestHouseholdMembership,
} from '../../../backend/test-helpers/entities/households.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { loginAsUser } from '../../helpers/auth.mts'
import { test, expect, type Page } from '../../helpers/test.mts'

async function createContributor(username: string) {
  return requireTestValue(
    await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { username }),
    'Expected household test user',
  )
}

async function chooseSubject(page: Page, username: string) {
  await navigateTo(page, '/experiences/create')
  await page.getByRole('combobox', { name: 'Experience subject' }).click()
  await page.getByRole('option').filter({ hasText: username }).click()
}

test('only the member can give the household owner access to their financial profile', async ({
  withMonitoredPage,
  page,
}) => {
  const suffix = randomSuffix()
  const owner = await createContributor(`hh-fa-owner-${suffix}`)
  const member = await createContributor(`hh-fa-member-${suffix}`)
  await deleteOwnedHouseholdsForTestUser(owner.id)
  const household = await insertTestHousehold(owner.id)
  await insertTestHouseholdMembership({
    householdId: household.id,
    individualId: requireTestValue(member.individual_id, 'Expected member individual'),
  })

  await loginAsUser(page, owner.id)
  await navigateTo(page, '/my/household')
  const ownerView = page.getByTestId('household-member-financial-access-status')
  await expect(ownerView).toHaveText('Has not allowed access to their financial profile')
  await expect(page.getByTestId('household-financial-access-toggle')).toHaveCount(0)
  await withMonitoredPage(async composerPage => {
    await loginAsUser(composerPage, owner.id)
    await chooseSubject(composerPage, member.username!)
    await expect(composerPage.getByTestId('experience-subject-no-financial-access')).toBeVisible()
  })

  await withMonitoredPage(async memberPage => {
    await loginAsUser(memberPage, member.id)
    await navigateTo(memberPage, '/my/household')
    const status = memberPage.getByTestId('household-financial-access-status')
    const toggle = memberPage.getByTestId('household-financial-access-toggle')
    await expect(status).toHaveText(
      'The household owner cannot see or change your financial profile. If you allow access, they can do both, and add approved cards and rewards statuses to it.',
    )

    const allowed = memberPage.waitForResponse(
      response =>
        new URL(response.url()).pathname ===
          `/api/v1/households/${household.id}/financial-access` &&
        response.request().method() === 'PUT',
    )
    await toggle.click()
    expect((await allowed).status()).toBe(204)
    await expect(toggle).toHaveText('Remove access')

    await reloadPage(page)
    await expect(ownerView).toHaveText('Allows you to see and change their financial profile')

    const removed = memberPage.waitForResponse(
      response =>
        new URL(response.url()).pathname ===
          `/api/v1/households/${household.id}/financial-access` &&
        response.request().method() === 'DELETE',
    )
    await toggle.click()
    expect((await removed).status()).toBe(204)
    await expect(toggle).toHaveText('Allow access')
  })
})
