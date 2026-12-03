import { waitForBelowFoldHydration } from './hydration.mts'
import { expect, type Page } from '@playwright/test'
import { openRadixDropdown } from 'vouchington-tooling/playwright'

export async function selectListFilter(
  page: Page,
  options: { combobox: string; option: string; param: string; value: string },
): Promise<void> {
  await page.waitForLoadState('load')
  await waitForBelowFoldHydration(page)
  const trigger = page.getByRole('combobox', { name: options.combobox })
  await expect(trigger).toBeVisible()
  await openRadixDropdown(trigger)
  const item = page.getByRole('option', { name: options.option, exact: true })
  await expect(item).toBeAttached()
  await item.click()
  await expect(page).toHaveURL(url => url.searchParams.get(options.param) === options.value)
  await expect(trigger).toContainText(options.option)
}

export function selectNewSort(page: Page): Promise<void> {
  return selectListFilter(page, {
    combobox: 'Sort list',
    option: 'New',
    param: 'sort',
    value: 'new',
  })
}
