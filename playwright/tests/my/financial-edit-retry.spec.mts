import { randomSuffix } from '@vouchington/playwright'
import { insertTestCard } from '../../../backend/test-helpers/entities/cards.mts'
import { insertTestRewardsProgramStatus } from '../../../backend/test-helpers/entities/rewards-program-statuses.mts'
import { insertTestSpendingCategory } from '../../../backend/test-helpers/entities/spending-categories.mts'
import { insertTestRewardsProgram } from '../../../backend/test-helpers/entities/rewards-programs.mts'
import {
  createHouseholdSpendingCategory,
  createIndividualRewardsProgramPointValuation,
  createIndividualRewardsProgramStatus,
  createIndividualCard,
} from '../../../backend/services/individuals-households/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { loseNextReply } from '../../helpers/lose-next-reply.mts'
import { test, expect, type Locator } from '../../helpers/test.mts'

type User = Awaited<ReturnType<typeof withCleanUser>>

const editors = [
  {
    path: 'cards',
    edit: 'cards-row-edit-button',
    save: 'cards-edit-save-button',
    seed: async (user: User) =>
      createIndividualCard(
        user,
        user,
        await insertTestCard({ createdById: user.id, name: `Travel ${randomSuffix()}` }),
      ),
  },
  {
    path: 'rewards-program-statuses',
    edit: 'rewards-status-edit-button',
    save: 'status-list-save',
    seed: async (user: User) =>
      createIndividualRewardsProgramStatus(
        user,
        user,
        await insertTestRewardsProgramStatus({ createdById: user.id }),
      ),
  },
  {
    path: 'rewards-program-point-valuations',
    edit: 'point-valuation-edit-button',
    save: 'point-valuation-edit-save-button',
    seed: async (user: User) =>
      createIndividualRewardsProgramPointValuation(
        user,
        user,
        await insertTestRewardsProgram({ createdById: user.id }),
        { value_per_point: { amount: 35000, currency: 'usd', scale: 6 } },
      ),
  },
  {
    path: 'spending-categories',
    edit: 'spending-category-edit-button',
    save: 'spending-category-edit-save-button',
    seed: async (user: User) =>
      createHouseholdSpendingCategory(
        user,
        user,
        await insertTestSpendingCategory({ createdById: user.id }),
        { amount: { amount: 500, currency: 'usd' } },
      ),
  },
] as const

for (const { path, edit, save, seed } of editors) {
  const isStatus = path === 'rewards-program-statuses'
  const entry = isStatus ? '2026-01-01' : 'Unwanted text'
  const label = isStatus ? 'Since' : 'Note'
  const enter = isStatus
    ? (field: Locator) => field.fill(entry)
    : (field: Locator) => field.pressSequentially(entry)

  test.describe(path, () => {
    test.use({
      allowErrorToasts: 'A successful save gets a simulated gateway timeout.',
      expectedServerErrors: [
        { pattern: new RegExp(`/my/${path}/`), reason: '504 after a committed edit' },
      ],
    })

    test('clearing the edit after a lost reply persists across reload', async ({ page }) => {
      const user = await withCleanUser(page)
      await seed(user)
      await navigateTo(page, `/my/${path}`)
      await expect(page.getByTestId(edit)).toBeEnabled()
      await page.getByTestId(edit).click()
      const field = page.getByLabel(label, { exact: true })
      await expect(field).toHaveValue('')
      await enter(field)
      await loseNextReply(page, 'PATCH', `**/api/v1/my/${path}/*`)
      await page.getByTestId(save).click()
      await expect(page.getByText(/Failed to update/)).toBeVisible()
      await expect(field).toHaveValue(entry)
      await field.clear()
      await page.getByTestId(save).click()
      await expect(page.getByTestId(edit)).toBeEnabled()
      await reloadPage(page)
      await expect(page.getByTestId(edit)).toBeEnabled()
      await page.getByTestId(edit).click()
      await expect(field).toHaveValue('')
    })
  })
}
