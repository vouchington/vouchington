import { test, expect } from '../../helpers/test.mts'
import { navigateTo, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'

test.describe('Web Search Page', () => {
  test('shows empty state initially, for short queries, and clears the search input', async ({
    page,
  }) => {
    await navigateTo(page, '/web-search')

    await expect(page.getByRole('heading', { level: 1, name: 'Web Search' })).toBeVisible()
    await expect(page.getByTestId('web-search-result-item')).toHaveCount(0)
    await waitForBelowFoldHydration(page)

    const main = page.getByRole('main')
    const searchInput = main.getByTestId('client-search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.pressSequentially('ab')
    await main.getByTestId('client-search-submit').click()

    await expect(page).toHaveURL(url => url.searchParams.get('query') === 'ab')
    await expect(main.getByTestId('empty-state')).toBeVisible()
    await expect(page.getByTestId('web-search-result-item')).toHaveCount(0)

    await searchInput.fill('')
    await expect(searchInput).toHaveValue('')
  })

  test('runs a web search, displays snippet, and opens the result', async ({ page }) => {
    await page.context().route('https://example.com/**', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><html><body><h1>Example Crawled Page</h1></body></html>',
      }),
    )

    await navigateTo(page, '/web-search')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await waitForBelowFoldHydration(page)

    const main = page.getByRole('main')
    const searchInput = main.getByTestId('client-search-input')
    await expect(searchInput).toBeEnabled()
    await searchInput.pressSequentially('pwwebsearchsnippet')
    await main.getByTestId('client-search-submit').click()

    await expect(page).toHaveURL(url => url.searchParams.get('query') === 'pwwebsearchsnippet')

    const items = page.getByTestId('web-search-result-item')
    await expect(items).not.toHaveCount(0)

    const firstItem = items.first()
    const resultLink = firstItem.getByTestId('web-search-result-link')
    await expect(resultLink).toBeVisible()
    await expect(firstItem.getByTestId('web-search-result-snippet')).toBeVisible()

    const [popup] = await Promise.all([page.waitForEvent('popup'), resultLink.click()])
    await expect(popup).toHaveURL('https://example.com/page1')
    await expect(popup.getByRole('heading', { level: 1 })).toHaveText('Example Crawled Page')
    await popup.close()
  })
})
