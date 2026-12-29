import { expect, type Locator, type Page } from '@playwright/test'

export async function searchNews(page: Page, query: string): Promise<void> {
  const main = page.getByRole('main')
  await main.getByRole('combobox', { name: 'Search news' }).fill(query)
  await main.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page).toHaveURL(
    url => url.pathname === '/news' && url.searchParams.get('q') === query,
  )
}

// Keep the seeded story on page one even when other workers publish newer articles.
export async function findPrimaryNewsCard(page: Page): Promise<Locator> {
  const title = 'Playwright Modal Story Primary'
  await searchNews(page, `#test-news-source ${title}`)
  const card = page.getByTestId('news-item-card').filter({ hasText: title })
  await expect(card).toBeVisible()
  return card
}
