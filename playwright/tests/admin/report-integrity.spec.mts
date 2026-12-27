import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { requireTestValue, scrollToLoadMore } from '@vouchington/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { selectIntegrityPenaltyStatus } from '../../helpers/integrity-penalties.mts'
import {
  createTestUser,
  insertTestReportAbusePenalty,
  insertTestReportIntegrityFlag,
  getTestReportAbusePenaltiesByFlagId,
} from '../../../backend/test-helpers/index.mts'

import { deleteTestReportIntegrityFixtures } from '@voucha/test-helpers/entities/report-integrity-cleanup'

function reportIntegrityUserFactory(cleanup: AsyncDisposableStack) {
  const userIds: string[] = []
  cleanup.defer(() => deleteTestReportIntegrityFixtures(userIds))
  return async () => {
    const user = await createTestUser()
    userIds.push(user.id)
    return user
  }
}

test.describe('Admin Report Integrity', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('browses and revokes report integrity penalties', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const createUser = reportIntegrityUserFactory(cleanup)
    const penalizedUser = requireTestValue(await createUser(), 'Failed to create penalized user')
    const flagId = await insertTestReportIntegrityFlag({ reportedUserId: penalizedUser.id })
    const penaltyId = await insertTestReportAbusePenalty({
      userId: penalizedUser.id,
      createdById: '019f0000-0000-7000-8000-000000000000',
      sourceFlagId: flagId,
    })

    await navigateTo(page, '/report-integrity/flags')
    await page.getByTestId('report-integrity-penalties-tab').click()
    await expect(page).toHaveURL(/\/report-integrity\/penalties$/)
    const heading = page.getByTestId('report-integrity-penalties-heading')
    await expect(heading).toBeVisible()
    const annualReviews = page.getByRole('region', { name: /annual penalty reviews/i })
    await expect(annualReviews).toBeVisible()
    const headingBeforeAnnualReviews = await heading.evaluate(
      (node, target) =>
        Boolean(target && node.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING),
      await annualReviews.elementHandle(),
    )
    expect(headingBeforeAnnualReviews).toBe(true)
    await expect(page.getByTestId('integrity-penalties-header-penalties')).toBeVisible()
    await expect(page.getByTestId('integrity-penalties-header-refresh')).toBeVisible()
    await expect(page.getByTestId('report-integrity-penalties-status-filter')).toBeVisible()
    await expect(page.getByTestId('report-integrity-flags-tab')).toBeVisible()
    const row = page.locator(`[data-integrity-penalty-id="${penaltyId}"]`)
    await expect(row).toBeVisible()
    const revoke = row.getByTestId('report-integrity-penalty-revoke')
    await revoke.click()
    await expect(revoke).toContainText('Confirm')
    const response = page.waitForResponse(
      candidate =>
        candidate.ok() &&
        candidate.url().endsWith(`/api/v1/report-integrity/penalties/${penaltyId}`) &&
        candidate.request().method() === 'DELETE',
    )
    await revoke.click()
    await response
    await expect(row).not.toBeAttached()
    await expect(page.getByTestId('report-integrity-penalty-reconciliation')).toHaveCount(0)
    await selectIntegrityPenaltyStatus(page, 'Revoked')
    await expect(page).toHaveURL('/report-integrity/penalties?status=revoked')
    await expect(page.getByRole('combobox', { name: 'Filter penalties by status' })).toContainText(
      'Revoked',
    )
    await expect(row).toBeVisible()
    await selectIntegrityPenaltyStatus(page, 'All')
    await expect(page).toHaveURL('/report-integrity/penalties?status=all')
    await expect(page.getByRole('combobox', { name: 'Filter penalties by status' })).toContainText(
      'All',
    )
    await expect(row).toBeVisible()
  })

  test('shows reconciliation after an uncertain revoke and failed exact read', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const createUser = reportIntegrityUserFactory(cleanup)
    const user = requireTestValue(await createUser(), 'Failed to create penalized user')
    const flagId = await insertTestReportIntegrityFlag({ reportedUserId: user.id })
    const penaltyId = await insertTestReportAbusePenalty({
      userId: user.id,
      createdById: '019f0000-0000-7000-8000-000000000000',
      sourceFlagId: flagId,
    })
    await page.route(`**/api/v1/report-integrity/penalties/${penaltyId}`, route =>
      route.abort('aborted'),
    )
    await navigateTo(page, '/report-integrity/penalties')
    const row = page.locator(`[data-integrity-penalty-id="${penaltyId}"]`)
    const revoke = row.getByTestId('report-integrity-penalty-revoke')
    await expect(revoke).toBeVisible()
    await revoke.click()
    await revoke.click()
    await expect(row.getByTestId('integrity-penalty-row-reconcile')).toBeVisible()
  })

  test('should redirect unauthenticated users to home', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/report-integrity/flags')
    await expect(page).toHaveURL('/')
  })

  test('should allow admin to access report integrity flags page', async ({ page }) => {
    await navigateTo(page, '/report-integrity/flags')

    await expect(page.getByTestId('report-integrity-flags-heading')).toBeVisible()
    await expect(page.getByTestId('integrity-flags-header-flags-link')).toBeVisible()
    await expect(page.getByTestId('integrity-flags-header-refresh')).toBeVisible()
  })

  test('should show status filter on report integrity flags page', async ({ page }) => {
    await navigateTo(page, '/report-integrity/flags')

    // Use aria-label to discriminate the header status-filter combobox from row-level
    // resolution selects seeded by parallel action tests.
    await expect(page.getByLabel('Filter flags by status')).toBeVisible()
  })
})

test.describe('Admin Report Integrity — pagination failure', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('shows retry after the next penalty page fails', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const createUser = reportIntegrityUserFactory(cleanup)
    // Keep this batch behind fresh penalties when other tests switch to Revoked or All.
    const createdAt = new Date(Date.now() - 24 * 60 * 60 * 1000)
    const user = await createUser()
    for (let index = 0; index < 26; index++) {
      await insertTestReportAbusePenalty({
        userId: user.id,
        createdById: '019f0000-0000-7000-8000-000000000000',
        createdAt,
        revokedAt: new Date(),
        revokedById: '019f0000-0000-7000-8000-000000000000',
      })
    }
    await page.route('**/api/v1/report-integrity/penalties?*', route => {
      if (new URL(route.request().url()).searchParams.has('after')) return route.abort('aborted')
      return route.continue()
    })
    await navigateTo(page, '/report-integrity/penalties')
    await selectIntegrityPenaltyStatus(page, 'Revoked')
    await expect(page).toHaveURL('/report-integrity/penalties?status=revoked')
    await expect(page.getByRole('combobox', { name: 'Filter penalties by status' })).toContainText(
      'Revoked',
    )
    await expect(page.getByTestId('paginated-list-continuation')).toBeVisible()
    // Clicking the button would race the load that starts when it scrolls into view.
    await scrollToLoadMore(page, { sentinelTestId: 'paginated-list-continuation' })
    await expect(page.getByTestId('integrity-penalties-client-retry')).toBeVisible()
  })
})

test.describe('Admin Report Integrity — flag actions', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('shows reconciliation after an uncertain flag mutation and failed exact read', async ({
    page,
  }) => {
    await using cleanup = new AsyncDisposableStack()
    const createUser = reportIntegrityUserFactory(cleanup)
    const reportedUser = requireTestValue(await createUser(), 'Failed to create reported user')
    const flagId = await insertTestReportIntegrityFlag({ reportedUserId: reportedUser.id })
    await page.route(`**/api/v1/report-integrity/flags/${flagId}`, route => route.abort('aborted'))
    await navigateTo(page, '/report-integrity/flags')
    const row = page.locator(`[data-report-integrity-flag-id="${flagId}"]`)
    await expect(row).toBeVisible()
    await row.getByTestId('report-integrity-resolution-select').click()
    await page.getByRole('listbox').getByRole('option', { name: 'Dismiss' }).click()
    await row.getByTestId('report-integrity-resolve').click()
    await expect(row.getByTestId('integrity-flag-action-row-reconcile')).toBeVisible()
  })

  test('admin can resolve/dismiss a report integrity flag', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const createUser = reportIntegrityUserFactory(cleanup)
    // Seed a fresh user and flag — report_integrity_flags requires exactly one entity FK (num_nonnulls = 1)
    const reportedUser = requireTestValue(await createUser(), 'Failed to create reported user')
    const flagId = await insertTestReportIntegrityFlag({
      reportedUserId: reportedUser.id,
      reporterCount: 3,
      newAccountReporterPct: 0.8,
    })

    await navigateTo(page, '/report-integrity/flags')
    await expect(page.getByTestId('report-integrity-flags-heading')).toBeVisible()

    // Scope to the seeded flag's row
    const flagRow = page.locator(`[data-report-integrity-flag-id="${flagId}"]`)
    await expect(flagRow).toBeVisible()

    // Open the resolution select and pick Dismiss
    const resolutionSelect = flagRow.getByTestId('report-integrity-resolution-select')
    await expect(resolutionSelect).toBeVisible()
    await resolutionSelect.click()
    await page.getByRole('listbox').getByRole('option', { name: 'Dismiss' }).click()

    // Click Resolve
    const resolveBtn = flagRow.getByTestId('report-integrity-resolve')
    await expect(resolveBtn).toBeEnabled()
    const resolveResponse = page.waitForResponse(
      resp =>
        resp.url().includes('/api/v1/report-integrity/flags') &&
        resp.request().method() === 'PATCH',
    )
    await resolveBtn.click()
    await resolveResponse

    // The row should now show resolved state (action buttons gone)
    await expect(flagRow.getByTestId('report-integrity-resolve')).not.toBeAttached()
    await expect(page.getByTestId('report-integrity-flag-reconciliation')).toHaveCount(0)
  })

  test('admin can investigate a report integrity flag', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const createUser = reportIntegrityUserFactory(cleanup)
    // Seed reporter users — applyReportAbusePenalty penalizes the flag's reporter rows
    const reporter1 = await createUser()
    const reporter2 = await createUser()
    const reportedUser = requireTestValue(await createUser(), 'Failed to create reported user')
    const flagId = await insertTestReportIntegrityFlag({
      reportedUserId: reportedUser.id,
      reporterCount: 2,
      newAccountReporterPct: 0.9,
      reporterUserIds: [
        requireTestValue(reporter1, 'Failed to create first reporter').id,
        requireTestValue(reporter2, 'Failed to create second reporter').id,
      ],
    })

    await navigateTo(page, '/report-integrity/flags')

    const flagRow = page.locator(`[data-report-integrity-flag-id="${flagId}"]`)
    await expect(flagRow).toBeVisible()

    const investigateBtn = flagRow.getByTestId('report-integrity-investigate')
    await expect(investigateBtn).toBeVisible()

    // First click shows the confirm state ('Confirm?')
    await investigateBtn.click()
    await expect(investigateBtn).toContainText('Confirm?')

    // Second click triggers the investigation
    const investigateResponse = page.waitForResponse(
      resp =>
        resp.url().includes('/api/v1/report-integrity/flags') &&
        resp.url().includes('/penalties') &&
        resp.request().method() === 'POST',
    )
    await investigateBtn.click()
    await investigateResponse

    // The active queue removes the authoritative flag after the penalty action resolves it.
    await expect(flagRow).not.toBeAttached()

    // Assert penalties were actually created for the seeded reporters
    const penalties = await getTestReportAbusePenaltiesByFlagId(flagId)
    expect(penalties).toHaveLength(2)
  })
})
