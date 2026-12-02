import { expect, type Page } from '@playwright/test'

export async function searchNews(page: Page, query: string): Promise<void> {
  const main = page.getByRole('main')
  await main.getByRole('combobox', { name: 'Search news' }).fill(query)
  await main.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(
    url => url.pathname === '/news' && url.searchParams.get('q') === query,
  )
}
