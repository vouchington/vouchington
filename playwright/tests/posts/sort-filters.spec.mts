import { test, expect } from '../../helpers/test.mts'
import { selectNewSort } from '../../helpers/list-filters.mts'
import {
  navigateTo,
  openRadixDropdown,
  waitForBelowFoldHydration,
} from 'vouchington-tooling/playwright'

test.describe('Post sort filters', () => {
  test('shows Hot and New sort options by default', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await waitForBelowFoldHydration(page)
    await page.getByTestId('list-filters-sort-trigger').press(' ')
    await expect(page.getByTestId('list-filters-sort-option-hot')).toBeVisible()
    await expect(page.getByTestId('list-filters-sort-option-new')).toBeVisible()
  })

  test('does not show Relevance sort option without a search query', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await waitForBelowFoldHydration(page)
    await page.getByTestId('list-filters-sort-trigger').press(' ')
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

    const sortTrigger = page.getByTestId('list-filters-sort-trigger')
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeVisible()
  })

  test('sets sort=relevance in URL when search is submitted', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await waitForBelowFoldHydration(page)
    const searchInput = page.getByTestId('list-filters-search-input')
    await searchInput.pressSequentially('chase')
    await searchInput.press('Enter')

    await expect(page).toHaveURL(/sort=relevance/)
    await expect(page).toHaveURL(/q=chase/)
    await expect(searchInput).toBeFocused()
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

    const sortTrigger = page.getByTestId('list-filters-sort-trigger')
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeVisible()
    await page.keyboard.press('Escape')

    await searchInput.clear()
    await searchInput.press('Enter')

    await expect(page).not.toHaveURL(/sort=relevance/)
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-relevance')).toBeHidden()
  })

  test('selecting Hot sort updates URL', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await selectNewSort(page)

    const sortTrigger = page.getByTestId('list-filters-sort-trigger')
    await expect(sortTrigger).toBeVisible()
    await openRadixDropdown(sortTrigger)
    await expect(page.getByTestId('list-filters-sort-option-hot')).toBeAttached()
    await page.getByTestId('list-filters-sort-option-hot').click()

    await expect(page).toHaveURL(/sort=hot/)
  })
})
