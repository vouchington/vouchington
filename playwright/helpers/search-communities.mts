import { expect, type Page } from '@playwright/test'
import { waitForBelowFoldHydration } from 'vouchington-tooling/playwright'

export async function searchCommunities(page: Page, query: string): Promise<void> {
  await page.waitForLoadState('load')
  await waitForBelowFoldHydration(page)
  const main = page.getByRole('main')
  const searchInput = main.getByRole('combobox', { name: 'Search communities by text or topic' })
  await expect(searchInput).toBeEnabled()
  await searchInput.fill(query)
  await main.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(
    url => url.pathname === '/communities' && url.searchParams.get('q') === query,
  )
}
