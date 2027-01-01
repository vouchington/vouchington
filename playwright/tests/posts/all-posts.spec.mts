import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { applyFilterMenu, openFilterMenu } from '../../helpers/list-filters.mts'

test.describe('All Posts Page', () => {
  test('should display all posts list page with title dropdown default "All"', async ({ page }) => {
    await navigateTo(page, '/posts')

    await expect(page.getByTestId('post-type-title-dropdown-trigger')).toContainText('All')
    await expect(page.getByTestId('list-filters-search-input')).toBeVisible()
  })

  test('should filter by sort order', async ({ page }) => {
    await navigateTo(page, '/posts')

    await openFilterMenu(page)
    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await page.getByTestId('list-filters-sort-option-new').click()
    await applyFilterMenu(page)

    await expect(page).toHaveURL(/.*sort=new/)
  })

  test('keeps the selected time range in the URL and drops it at the default', async ({ page }) => {
    await navigateTo(page, '/posts')

    const trigger = page.getByTestId('post-time-range-trigger')

    await openFilterMenu(page)
    await expect(trigger).toContainText('Default')
    await trigger.press(' ')
    await page.getByTestId('post-time-range-option-all').click()
    // Nothing applies before the form is submitted.
    await expect(trigger).toContainText('All')
    await expect(page).not.toHaveURL(/time_range=/)
    await applyFilterMenu(page)
    await expect(page).toHaveURL(/time_range=all/)
    await expect(page.getByTestId('filter-menu-trigger')).toHaveAccessibleName('Filters (1)')

    await reloadPage(page)
    await openFilterMenu(page)
    await expect(trigger).toContainText('All')
    await trigger.press(' ')
    await page.getByTestId('post-time-range-option-1m').click()
    await applyFilterMenu(page)
    await expect(page).toHaveURL(/time_range=1m/)

    await openFilterMenu(page)
    await expect(trigger).toContainText('30')
    await trigger.press(' ')
    await page.getByTestId('post-time-range-option-default').click()
    await applyFilterMenu(page)
    await expect(page).not.toHaveURL(/time_range=/)
    await expect(page.getByTestId('filter-menu-trigger')).toHaveAccessibleName('Filters')
  })

  test('does not show a separate Post Type filter', async ({ page }) => {
    await navigateTo(page, '/posts')

    await openFilterMenu(page)
    await expect(page.getByTestId('list-filters-sort-trigger')).toBeVisible()
    await expect(page.getByTestId('post-filters-type-trigger')).toHaveCount(0)
  })
})
