import { expect, type Page } from './test.mts'
import { openRadixDropdown, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'

export type IntegrityPenaltyStatus = 'active' | 'revoked' | 'all'

const STATUS_LABELS: Record<IntegrityPenaltyStatus, string> = {
  active: 'Active',
  revoked: 'Revoked',
  all: 'All',
}

export async function selectIntegrityPenaltyStatus(
  page: Page,
  basePath: '/report-integrity/penalties' | '/vote-integrity/penalties',
  status: IntegrityPenaltyStatus,
): Promise<void> {
  const label = STATUS_LABELS[status]
  const statusFilter = page.getByRole('combobox', { name: 'Filter penalties by status' })
  await expect(statusFilter).toBeVisible()
  await expect(statusFilter).toBeEnabled()
  await openRadixDropdown(statusFilter)
  const option = page.getByRole('listbox').getByRole('option', { name: label, exact: true })
  await expect(option).toBeAttached()
  await option.click()
  await expect(page).toHaveURL(`${basePath}?status=${status}`)
  await page.waitForLoadState('load')
  await waitForBelowFoldHydration(page)
  await expect(statusFilter).toContainText(label)
}
