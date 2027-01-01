import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

test.describe('Cards Page', () => {
  test('should display cards list page', async ({ page }) => {
    await navigateTo(page, '/cards')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Cards')
    await expect(page.getByTestId('topic-card').first()).toBeVisible()

    await expect(page.getByTestId('list-filters-search-input')).toBeVisible()

    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await expect(page.getByTestId('list-filters-sort-option-new')).toBeVisible()
    await expect(page.getByTestId('list-filters-sort-option-best')).toBeVisible()
  })

  test('should filter by sort order', async ({ page }) => {
    await navigateTo(page, '/cards')

    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await page.getByTestId('list-filters-sort-option-best').click()
    await page.getByTestId('list-filters-search-submit').click()

    await expect(page).toHaveURL(/sort=best/)
  })

  test('should be mobile responsive', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await navigateTo(page, '/cards')

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    const content = page.getByTestId('page-content-wrapper')
    await expect(content.getByTestId('list-filters-search-input')).toBeVisible()
    await expect(content.getByTestId('list-filters-search-submit')).toBeVisible()
    await expect(content.getByTestId('filter-menu-trigger')).toBeVisible()
  })
})
