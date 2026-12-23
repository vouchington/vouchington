import { expect, type Locator, type Page } from '@playwright/test'
import { openRadixDropdown } from '@vouchington/playwright'

export function getFeedSubFilterTab(page: Page, label: string): Locator {
  return page
    .getByRole('navigation', { name: 'Feed filters' })
    .getByRole('link', { name: label, exact: true })
}

export async function expectActiveFeedSubFilter(page: Page, label: string): Promise<void> {
  await expect(getFeedSubFilterTab(page, label)).toHaveAttribute('aria-current', 'page')
}

export async function selectFeedSubFilter(page: Page, label: string): Promise<void> {
  await getFeedSubFilterTab(page, label).click()
}

export async function selectFeedCategory(page: Page, label: string): Promise<void> {
  await expect(page.getByRole('menu')).toBeHidden()
  const trigger = page.getByTestId('feed-title-dropdown-trigger')
  await expect(trigger).toBeVisible()
  await openRadixDropdown(trigger)
  const item = page.getByRole('menu').getByRole('menuitem', { name: label, exact: true })
  await expect(item).toBeAttached()
  await item.click()
}
