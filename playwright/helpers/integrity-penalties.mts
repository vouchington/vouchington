import { waitForBelowFoldHydration } from './hydration.mts'
import { expect, type Page } from './test.mts'
import { openRadixDropdown } from 'vouchington-tooling/playwright'

export type IntegrityPenaltyStatusLabel = 'Active' | 'Revoked' | 'All'

export async function selectIntegrityPenaltyStatus(
  page: Page,
  label: IntegrityPenaltyStatusLabel,
): Promise<void> {
  await waitForBelowFoldHydration(page)
  const statusFilter = page.getByRole('combobox', { name: 'Filter penalties by status' })
  await expect(statusFilter).toBeVisible()
  await expect(statusFilter).toBeEnabled()
  await openRadixDropdown(statusFilter)
  const option = page.getByRole('listbox').getByRole('option', { name: label, exact: true })
  await expect(option).toBeAttached()
  await option.click()
  await page.waitForLoadState('load')
  await waitForBelowFoldHydration(page)
}
