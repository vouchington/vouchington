import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { createTestMembership } from '../../../backend/test-helpers/index.mts'
import { invalidate } from '../../../backend/services/entity-cache/invalidate.mts'
import { featureFlagsConfig } from '../../../backend/services/feature-flags/config.mts'

test.describe('Moderation transparency page', () => {
  test.beforeAll(async () => {
    await featureFlagsConfig.waitForInitialization()
    await featureFlagsConfig.setFields({ moderationTransparency: true })
  })

  test.afterAll(async () => {
    await featureFlagsConfig.setFields({ moderationTransparency: false })
  })

  test('free user sees upgrade prompt and clicks View Plans to reach /plans', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/moderation-transparency')

    await expect(page.getByTestId('moderation-transparency-page')).toBeVisible()
    const viewPlansLink = page.getByTestId('moderation-transparency-panel-view-plans')
    await expect(viewPlansLink).toBeVisible()

    await viewPlansLink.click()

    await expect(page).toHaveURL('/plans')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('Plus member views moderation transparency and switches period filter', async ({ page }) => {
    const user = await withCleanUser(page)
    await createTestMembership({ user_id: user.id, plan: 'plus' })
    await invalidate.users(user.id)

    await navigateTo(page, '/moderation-transparency')

    await expect(page.getByTestId('moderation-transparency-page')).toBeVisible()
    await expect(page.getByTestId('moderation-transparency-panel-view-plans')).toHaveCount(0)

    await page.getByTestId('moderation-analytics-range').click()
    await page.getByRole('option', { name: 'Last 7 days' }).click()

    await expect(page).toHaveURL('/moderation-transparency?range=7d')
    await expect(page.getByTestId('moderation-transparency-page')).toBeVisible()
  })
})
