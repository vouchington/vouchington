import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

const COMMUNITY_SLUG = 'playwright-popular-community'
const COMMUNITY_NAME = '000 Playwright Popular Community'

test.describe('Communities Browse Page', () => {
  test('visitor searches communities by typing, opens a community detail page, and returns via breadcrumb', async ({
    page,
  }) => {
    await navigateTo(page, '/communities')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Communities')
    await waitForBelowFoldHydration(page)

    const main = page.getByRole('main')
    await main
      .getByRole('combobox', { name: 'Search communities by text or topic' })
      .fill(COMMUNITY_NAME)
    await main.getByRole('button', { name: 'Search', exact: true }).click()

    await expect(page).toHaveURL(
      url => url.pathname === '/communities' && url.searchParams.get('q') === COMMUNITY_NAME,
    )
    await expect(page.getByTestId('community-card').first()).toBeVisible()
    await expect(page.getByTestId(`community-card-link-${COMMUNITY_SLUG}`)).toContainText(
      COMMUNITY_NAME,
    )
    await expect(page.getByTestId('community-card-owner')).not.toBeAttached()

    await page.getByTestId(`community-card-link-${COMMUNITY_SLUG}`).click()
    await expect(page).toHaveURL(`/communities/${COMMUNITY_SLUG}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(COMMUNITY_NAME)

    await page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Communities' })
      .click()
    await expect(page).toHaveURL('/communities')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Communities')
  })

  test('visitor sorts communities by Name via sort dropdown', async ({ page }) => {
    await navigateTo(page, '/communities')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Communities')
    await waitForBelowFoldHydration(page)

    await page.getByTestId('list-filters-sort-trigger').click()
    await page.getByTestId('list-filters-sort-option-name').click()
    await page.getByTestId('list-filters-search-submit').click()

    await expect(page).toHaveURL(/sort=name/)
    await expect(page.getByTestId('community-card').first()).toBeVisible()
  })
})
