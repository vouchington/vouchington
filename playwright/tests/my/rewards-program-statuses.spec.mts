import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestRewardsProgramStatus } from '../../../backend/test-helpers/entities/rewards-program-statuses.mts'
import { createIndividualRewardsProgramStatus } from '../../../backend/services/individuals-households/index.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'

test('a slow status save locks both dates and Cancel until the row returns', async ({ page }) => {
  const user = await withCleanUser(page)
  const id = await insertTestRewardsProgramStatus({ createdById: user.id })
  await createIndividualRewardsProgramStatus(user, user, id)
  await navigateTo(page, '/my/rewards-program-statuses')
  const edit = page.getByTestId('rewards-status-edit-button')
  await edit.click()
  const since = page.getByLabel('Since', { exact: true })
  await since.fill('2026-11-02')
  const endpoint = '**/api/v1/my/rewards-program-statuses/*'
  const release = Promise.withResolvers<void>()
  await page.route(
    endpoint,
    async route => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  try {
    const pending = page.waitForRequest(endpoint)
    await page.getByTestId('status-list-save').press('Enter')
    await pending
    await expect(since).toBeDisabled()
    await expect(page.getByLabel('Until', { exact: true })).toBeDisabled()
    await expect(page.getByTestId('status-list-cancel')).toBeDisabled()
  } finally {
    release.resolve()
  }
  await expect(edit).toBeFocused()
  await reloadPage(page)
  await edit.click()
  await expect(since).toHaveValue('2026-11-02')
})

test.describe('My Rewards Program Statuses', () => {
  test.use({ storageState: AUTH_STATE })

  test.beforeEach(async ({ page }) => {
    await navigateTo(page, '/my/rewards-program-statuses')
  })

  test('displays page heading', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Rewards Program Statuses')
  })

  test('displays seeded status', async ({ page }) => {
    await expect(page.getByTestId('rewards-status-name')).toContainText(
      'Chase Sapphire Preferred Status',
    )
  })

  test('add form is always visible without clicking any button', async ({ page }) => {
    await expect(page.getByTestId('rewards-program-statuses-manager')).toBeVisible()
    await expect(page.getByTestId('rewards-status-add-heading')).toBeVisible()
  })

  test('shows date fields when editing', async ({ page }) => {
    await page.getByTestId('rewards-status-edit-button').click()
    await expect(page.getByTestId('rewards-status-since-label')).toBeVisible()
    await expect(page.getByTestId('rewards-status-until-label')).toBeVisible()
    await expect(page.getByTestId('status-list-save')).toBeVisible()
    await expect(page.getByTestId('status-list-cancel')).toBeVisible()
  })

  test('shows remove confirmation controls and the add submit control', async ({ page }) => {
    await expect(page.getByTestId('add-status-form-add')).toBeAttached()
    await page.getByTestId('status-summary-remove').click()
    await expect(page.getByTestId('status-summary-confirm')).toBeVisible()
    await expect(page.getByTestId('status-summary-cancel')).toBeVisible()
  })

  test('responsive layout on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await navigateTo(page, '/my/rewards-program-statuses')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Rewards Program Statuses')
    await expect(page.getByTestId('rewards-status-name')).toContainText(
      'Chase Sapphire Preferred Status',
    )
  })
})
