import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import {
  createTestUser,
  insertTestCommunity,
  insertTestModeratorAction,
} from '../../../backend/test-helpers/index.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

test.describe('admin modlog', () => {
  let actorAUsername = ''
  let reasonA = ''
  let actorBUsername = ''
  let communitySlugB = ''
  let reasonB = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()

    actorAUsername = `modlog-actor-a-${suffix}`
    const actorA = requireTestValue(
      await createTestUser({ username: actorAUsername }),
      'Failed to create modlog actor A',
    )
    reasonA = `Modlog ban fixture ${suffix}`
    await insertTestModeratorAction({
      actorId: actorA.id,
      actionType: 'ban',
      reason: reasonA,
    })

    actorBUsername = `modlog-actor-b-${suffix}`
    const actorB = requireTestValue(
      await createTestUser({ username: actorBUsername }),
      'Failed to create modlog actor B',
    )
    communitySlugB = `modlog-community-${suffix}`
    const communityB = await insertTestCommunity({
      createdById: actorB.id,
      visibility: 'public',
      slug: communitySlugB,
    })
    reasonB = `Modlog remove fixture ${suffix}`
    await insertTestModeratorAction({
      actorId: actorB.id,
      actionType: 'remove',
      communityId: communityB.id,
      reason: reasonB,
    })
  })

  test('admin filters modlog by user and community and sees rows update', async ({ page }) => {
    await navigateTo(page, '/admin/modlog')
    await expect(page.getByTestId('admin-modlog-heading')).toBeVisible()
    await waitForBelowFoldHydration(page)

    const actorFilter = page.getByRole('combobox', { name: 'Filter by user' })
    await expect(actorFilter).toBeVisible()
    await actorFilter.pressSequentially(actorAUsername)
    const actorOption = page.getByRole('option').filter({ hasText: actorAUsername })
    await expect(actorOption).toBeVisible()
    await actorOption.click()

    await expect(page).toHaveURL(`/admin/modlog?actor=${actorAUsername}`)
    const rows = page.getByTestId('admin-modlog-row')
    await expect(rows).toHaveCount(1)
    await expect(rows).toBeVisible()
    await expect(rows).toContainText(actorAUsername)
    await expect(rows).toContainText('Ban')
    await expect(rows).toContainText(reasonA)

    const clearUserButton = page.getByRole('button', { name: 'Clear user' })
    await expect(clearUserButton).toBeVisible()
    await clearUserButton.click()

    await expect(page).toHaveURL('/admin/modlog')
    await expect(rows.filter({ hasText: reasonB })).toBeVisible()

    const communityFilter = page.getByRole('combobox', { name: 'Filter by community' })
    await expect(communityFilter).toBeVisible()
    await communityFilter.pressSequentially(communitySlugB)
    const communityOption = page.getByRole('option').filter({ hasText: communitySlugB })
    await expect(communityOption).toBeVisible()
    await communityOption.click()

    await expect(page).toHaveURL(`/admin/modlog?community=${communitySlugB}`)
    await expect(rows).toHaveCount(1)
    await expect(rows).toBeVisible()
    await expect(rows).toContainText(actorBUsername)
    await expect(rows).toContainText('Remove')
    await expect(rows).toContainText(reasonB)

    const clearCommunityButton = page.getByRole('button', { name: 'Clear community' })
    await expect(clearCommunityButton).toBeVisible()
    await clearCommunityButton.click()

    await expect(page).toHaveURL('/admin/modlog')
    await expect(rows.filter({ hasText: reasonA })).toBeVisible()
  })
})
