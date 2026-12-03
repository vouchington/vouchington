import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import {
  createTestUser,
  insertTestAiUsageRecord,
  insertTestCommunity,
} from '../../../backend/test-helpers/index.mts'

const COMMUNITY_COUNT = 26

test.describe('Admin AI Costs', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  let topSlug = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    const owner = requireTestValue(
      await createTestUser({ username: `ai-costs-${suffix}` }),
      'Failed to create AI costs test user',
    )
    topSlug = `ai-cost-${suffix}-0`

    await Promise.all(
      Array.from({ length: COMMUNITY_COUNT }, async (_, index) => {
        const community = await insertTestCommunity({
          createdById: owner.id,
          visibility: 'private',
          slug: `ai-cost-${suffix}-${index}`,
        })
        await insertTestAiUsageRecord({
          communityId: community.id,
          agentSlug: 'ai-costs-spec',
          inputTokens: index === 0 ? 1234 : 100,
          outputTokens: index === 0 ? 567 : 50,
          costMicrounits: index === 0 ? 999_000_000 : 1000 + index,
        })
      }),
    )
  })

  test('admin views community AI cost totals and paginates through results', async ({ page }) => {
    await navigateTo(page, '/admin/ai-costs')

    await expect(page.getByTestId('admin-ai-costs')).toBeVisible()
    await expect(page.getByTestId('admin-ai-costs-empty')).toHaveCount(0)

    const rows = page.getByTestId('admin-ai-costs-row')
    const topRow = rows.filter({ hasText: topSlug })
    await expect(topRow).toBeVisible()
    await expect(topRow).toContainText('1,234')
    await expect(topRow).toContainText('567')
    await expect(topRow).toContainText('$999.00')

    const nextLink = page.getByTestId('admin-pagination-next')
    await expect(nextLink).toBeVisible()
    await nextLink.click()

    await expect(page).toHaveURL(/\/admin\/ai-costs\?after=/)
    await expect(rows.first()).toBeVisible()
    await expect(topRow).toHaveCount(0)

    const previousLink = page.getByTestId('admin-pagination-previous')
    await expect(previousLink).toBeVisible()
    await previousLink.click()

    await expect(page).toHaveURL('/admin/ai-costs')
    await expect(topRow).toBeVisible()
  })
})
