import { expect, type Page } from '@playwright/test'
import { openRadixDropdown } from 'vouchington-tooling/playwright'

async function selectFeedDropdownItem(
  page: Page,
  triggerTestId: 'feed-sub-filter-trigger' | 'feed-title-dropdown-trigger',
  label: string,
): Promise<void> {
  await expect(page.getByRole('menu')).toBeHidden()
  // oxlint-disable-next-line no-mistakes/playwright-literals -- helper forwards static union of literal test ids
  const trigger = page.getByTestId(triggerTestId)
  await expect(trigger).toBeVisible()
  await openRadixDropdown(trigger)
  const item = page.getByRole('menu').getByRole('menuitem', { name: label, exact: true })
  await expect(item).toBeAttached()
  await item.click()
}

export function selectFeedSubFilter(page: Page, label: string): Promise<void> {
  return selectFeedDropdownItem(page, 'feed-sub-filter-trigger', label)
}

export function selectFeedCategory(page: Page, label: string): Promise<void> {
  return selectFeedDropdownItem(page, 'feed-title-dropdown-trigger', label)
}
