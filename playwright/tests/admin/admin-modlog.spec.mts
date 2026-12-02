import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo, randomSuffix, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { createTestUser, insertTestModeratorAction } from '../../../backend/test-helpers/index.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

test.describe('admin modlog', () => {
  let actorUsername = ''
  let reason = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    actorUsername = `modlog-actor-${suffix}`
    const actor = await createTestUser({ username: actorUsername })
    reason = `Modlog fixture ${suffix}`
    await insertTestModeratorAction({ actorId: actor.id, actionType: 'ban', reason })
  })

  test('admin sees the filtered moderation action', async ({ page }) => {
    await navigateTo(page, '/admin/modlog')
    await expect(page.getByTestId('admin-modlog-heading')).toBeVisible()
    await waitForBelowFoldHydration(page)

    const actorFilter = page.getByRole('combobox', { name: 'Filter by user' })
    await expect(actorFilter).toBeVisible()
    await actorFilter.pressSequentially(actorUsername)
    const actorOption = page.getByRole('option').filter({ hasText: actorUsername })
    await expect(actorOption).toBeVisible()
    await actorOption.click()

    await expect(page).toHaveURL(`/admin/modlog?actor=${actorUsername}`)
    const row = page.getByTestId('admin-modlog-row')
    await expect(row).toHaveCount(1)
    await expect(row).toBeVisible()
    await expect(row).toContainText(actorUsername)
    await expect(row).toContainText('Ban')
    await expect(row).toContainText(reason)
  })
})
