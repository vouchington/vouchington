import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { applyFilterMenu, openFilterMenu, selectNewSort } from '../../helpers/list-filters.mts'
import { openRadixDropdown } from '@vouchington/playwright'

test.describe('Post sort filters', () => {
  test('shows Hot and New sort options by default', async ({ page }) => {
    await navigateTo(page, '/discussions')

    await openFilterMenu(page)
    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await expect(page.getByTestId('list-filters-sort-option-hot')).toBeVisible()
    await expect(page.getByTestId('list-filters-sort-option-new')).toBeVisible()
  })

  test('does not show Relevance sort option without a search query', async ({ page }) => {
    await navigateTo(page, '/discussions')

    await openFilterMenu(page)
    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await expect(page.getByTestId('list-filters-sort-option-new')).toBeVisible()
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeHidden()
  })

  test('shows Relevance sort option when a search query is active', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await selectNewSort(page)

    const searchInput = page.getByLabel('Search list')
    await searchInput.pressSequentially('test')
    await searchInput.press('Enter')
    await expect(page).toHaveURL(
      url => url.searchParams.get('q') === 'test' && url.searchParams.get('sort') === 'new',
    )

    await openFilterMenu(page)
    const sortTrigger = page.getByTestId('list-filters-sort-trigger')
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeVisible()
  })

  test('sets sort=relevance in URL when search is submitted', async ({ page }) => {
    await navigateTo(page, '/discussions')

    const searchInput = page.getByTestId('list-filters-search-input')
    await searchInput.pressSequentially('chase')
    await searchInput.press('Enter')

    await expect(page).toHaveURL(/sort=relevance/)
    await expect(page).toHaveURL(/q=chase/)
    await expect(searchInput).toBeFocused()
    await openFilterMenu(page)
    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('Relevance sort option disappears after clearing search', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await page.waitForLoadState('load')
    await waitForBelowFoldHydration(page)

    const searchInput = page.getByTestId('list-filters-search-input')
    await searchInput.pressSequentially('test')
    await searchInput.press('Enter')
    await expect(page).toHaveURL(
      url => url.searchParams.get('q') === 'test' && url.searchParams.get('sort') === 'relevance',
    )

    await openFilterMenu(page)
    const sortTrigger = page.getByTestId('list-filters-sort-trigger')
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('filter-menu')).toHaveCount(0)

    await searchInput.clear()
    await searchInput.press('Enter')

    await expect(page).not.toHaveURL(/sort=relevance/)
    await openFilterMenu(page)
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeHidden()
  })

  test('selecting Hot sort updates URL', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await selectNewSort(page)

    await openFilterMenu(page)
    const sortTrigger = page.getByTestId('list-filters-sort-trigger')
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-hot')).toBeAttached()
    await page.getByTestId('list-filters-sort-option-hot').click()
    await applyFilterMenu(page)

    await expect(page).toHaveURL(/sort=hot/)
  })
})
