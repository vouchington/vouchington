import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { randomSuffix } from '@vouchington/playwright'
import { insertTestSpendingCategory } from '../../../backend/test-helpers/entities/spending-categories.mts'
import { insertTestRewardsProgram } from '../../../backend/test-helpers/entities/rewards-programs.mts'
import {
  createHouseholdSpendingCategory,
  createIndividualRewardsProgramPointValuation,
} from '../../../backend/services/individuals-households/index.mts'

test('spending keeps a second edit open when the first save finishes', async ({ page }) => {
  const user = await withCleanUser(page)
  for (const name of ['Personal', 'Family']) {
    const id = await insertTestSpendingCategory({
      createdById: user.id,
      name: `${name} ${randomSuffix()}`,
    })
    await createHouseholdSpendingCategory(user, user, id, {
      amount: { amount: 100, currency: 'usd' },
    })
  }
  const { personal, family } = await saveOverlappingEdits(
    page,
    '/my/spending-categories',
    'spending-category-edit-amount-input',
  )
  await expect(personal.getByTestId('spending-category-amount')).toContainText('$0.03')
  await expect(family.getByTestId('spending-category-amount')).toContainText('$0.04')
})

test('point valuations keep a second edit open when the first save finishes', async ({ page }) => {
  const user = await withCleanUser(page)
  for (const name of ['Personal', 'Family']) {
    const id = await insertTestRewardsProgram({
      createdById: user.id,
      name: `${name} ${randomSuffix()}`,
    })
    await createIndividualRewardsProgramPointValuation(user, user, id, {
      value_per_point: { amount: 35_000, currency: 'usd', scale: 6 },
    })
  }
  const { personal, family } = await saveOverlappingEdits(
    page,
    '/my/rewards-program-point-valuations',
    'point-valuation-edit-cpp-input',
  )
  await expect(personal.getByTestId('point-valuation-cpp-display')).toHaveText('$0.03 per point')
  await expect(family.getByTestId('point-valuation-cpp-display')).toHaveText('$0.04 per point')
})

async function saveOverlappingEdits(page: Page, path: string, field: string) {
  await navigateTo(page, path)
  const rows = page.getByRole('listitem')
  const personal = rows.filter({ hasText: 'Personal' })
  const family = rows.filter({ hasText: 'Family' })
  const input = page.getByTestId(field)
  const save = page.getByRole('button', { name: 'Save', exact: true })
  await personal.getByRole('button', { name: 'Edit', exact: true }).click()
  await input.fill('0.03')
  const release = Promise.withResolvers<void>()
  const endpoint = `**/api/v1${path}/*`
  await page.route(
    endpoint,
    async route => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  const saving = page.waitForRequest(endpoint)
  try {
    await save.click()
    await saving
    await family.getByRole('button', { name: 'Edit', exact: true }).click()
    await input.fill('0.04')
  } finally {
    release.resolve()
  }
  await expect(personal).toContainText('$0.03')
  await expect(input).toHaveValue('0.04')
  await save.click()
  await expect(family).toContainText('$0.04')
  await reloadPage(page)
  return { personal, family }
}
