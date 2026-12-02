import { test, expect } from '../../helpers/test.mts'
import { navigateTo, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'

test.describe('Spending Categories Page', () => {
  test('searches spending categories and opens category detail page', async ({ page }) => {
    await navigateTo(page, '/spending-categories')
    await waitForBelowFoldHydration(page)

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Spending Categories')
    const searchInput = page.getByTestId('list-filters-search-input')
    await expect(searchInput).toBeVisible()
    await expect(searchInput).toBeEnabled()

    await searchInput.fill('Groceries')
    await searchInput.press('Enter')
    await expect(page).toHaveURL(url => url.searchParams.get('q') === 'Groceries')

    const card = page.getByTestId('topic-card').filter({ hasText: 'Groceries' }).first()
    await expect(card).toBeVisible()

    await card.getByRole('link', { name: 'Groceries', exact: true }).click()

    await expect(page).toHaveURL(/\/topic\/.+\/posts$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Groceries')
  })
})
