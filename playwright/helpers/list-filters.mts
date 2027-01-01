import { waitForBelowFoldHydration } from './hydration.mts'
import { expect, type Page } from '@playwright/test'
import { openRadixDropdown } from '@vouchington/playwright'

/** Opens the menu that holds a list's filters: when it has two or more, and always on a phone. */
export async function openFilterMenu(page: Page): Promise<void> {
  const trigger = page.getByTestId('filter-menu-trigger')
  await expect(trigger).toBeVisible()
  await expect(trigger).toBeEnabled()
  // A focused trigger does not scroll back into view when a key is pressed on it.
  await trigger.scrollIntoViewIfNeeded()
  await openRadixDropdown(trigger)
  await expect(page.getByTestId('filter-menu')).toBeVisible()
}

/** Picks an option of a dropdown on a list with no search field, which applies at once. */
export async function selectInstantFilter(
  page: Page,
  options: { combobox: string; option: string; param: string; value: string },
): Promise<void> {
  await page.waitForLoadState('load')
  await waitForBelowFoldHydration(page)
  const trigger = page.getByRole('combobox', { name: options.combobox })
  await expect(trigger).toBeVisible()
  await expect(trigger).toBeEnabled()
  await openRadixDropdown(trigger)
  await page.getByRole('option', { name: options.option, exact: true }).click()
  await expect(page).toHaveURL(url => url.searchParams.get(options.param) === options.value)
}

/** Applies the choices made in the filter menu, which closes it. */
export async function applyFilterMenu(page: Page): Promise<void> {
  await page.getByTestId('filter-menu-submit').click()
  await expect(page.getByTestId('filter-menu')).toHaveCount(0)
}

/** Picks an option of a filter in the filter menu and applies it. */
export async function selectListFilter(
  page: Page,
  options: { combobox: string; option: string; param: string; value: string },
): Promise<void> {
  await page.waitForLoadState('load')
  await waitForBelowFoldHydration(page)
  await openFilterMenu(page)
  const trigger = page.getByRole('combobox', { name: options.combobox })
  await expect(trigger).toBeVisible()
  await openRadixDropdown(trigger)
  const item = page.getByRole('option', { name: options.option, exact: true })
  await expect(item).toBeAttached()
  await item.click()
  await expect(trigger).toContainText(options.option)
  await applyFilterMenu(page)
  await expect(page).toHaveURL(url => url.searchParams.get(options.param) === options.value)
}

export function selectNewSort(page: Page): Promise<void> {
  return selectListFilter(page, {
    combobox: 'Sort list',
    option: 'New',
    param: 'sort',
    value: 'new',
  })
}
