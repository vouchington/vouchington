import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { navigateTo, randomSuffix, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestCrawler, insertTestUrlHostname } from '../../../backend/test-helpers/index.mts'

test.describe('Admin Domains', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })
  let blockedHostname = ''
  let detailHostname = ''
  let quickAddHostname = ''

  test.beforeAll(async () => {
    protectPlaywrightHookTimeouts(test.info())
    const suffix = randomSuffix()
    blockedHostname = `pw-unblock-${suffix}.example.net`
    detailHostname = `pw-domain-${suffix}.example.net`
    quickAddHostname = `pw-quick-block-${suffix}.example.net`
    const [hostnameId] = await Promise.all([
      insertTestUrlHostname({ hostname: detailHostname }),
      insertTestUrlHostname({ hostname: blockedHostname, is_blocked: true }),
    ])
    await insertTestCrawler({ hostnameId, description: 'Owned domain crawler' })
  })

  test('shows the unblock confirmation for an isolated blocked hostname', async ({ page }) => {
    await navigateTo(page, `/domain/${blockedHostname}`)
    await page.getByTestId('domain-tab-moderation').click()
    await page.getByTestId('hostname-blocked-switch').click()
    await expect(page.getByTestId('hostname-moderation-controls-unblock')).toBeVisible()
  })

  test('allows anonymous users to view domains list without admin filters', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/domains')

    await expect(page).toHaveURL('/domains')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Domains')

    // Admin-only filter dropdowns should not be visible for non-admins
    const blockedFilter = page.getByLabel('Blocked filter', { exact: true })
    const crawlableFilter = page.getByLabel('Crawlable filter', { exact: true })
    await expect(blockedFilter).toBeHidden()
    await expect(crawlableFilter).toBeHidden()
  })

  test('should allow admin to view domains list with admin filters and quick-add form', async ({
    page,
  }) => {
    await navigateTo(page, '/domains')

    // Check page title
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Domains')

    // Admin-only filter dropdowns should be visible for admins
    const blockedFilterAdmin = page.getByLabel('Blocked filter', { exact: true })
    const crawlableFilterAdmin = page.getByLabel('Crawlable filter', { exact: true })
    await expect(blockedFilterAdmin).toBeVisible()
    await expect(crawlableFilterAdmin).toBeVisible()

    // Quick-add block form is visible for admins
    await expect(page.getByTestId('block-hostname-quick-add')).toBeVisible()
    await expect(page.getByTestId('block-hostname-quick-add-block-hostname')).toBeVisible()
    await page
      .getByTestId('block-hostname-quick-add')
      .locator('input')
      .pressSequentially(quickAddHostname)
    await page.getByTestId('block-hostname-quick-add-block-hostname').click()
    await expect(page.getByTestId('block-hostname-quick-add-confirm-block-hostname')).toBeVisible()
    await page.getByRole('alertdialog').press('Escape')

    await expect(page.getByTestId('domains-search-input')).toBeVisible()
  })

  test('should filter domains by search query', async ({ page }) => {
    await navigateTo(page, '/domains')

    await waitForBelowFoldHydration(page)
    await page.getByTestId('domains-search-input').pressSequentially(detailHostname)
    const searchButton = page.getByTestId('domains-search-submit')
    await searchButton.click()
    await expect(page).toHaveURL(/query=/)

    await expect(
      page.getByTestId('domains-list-hostname-link').filter({ hasText: detailHostname }),
    ).toBeVisible()
  })

  test('should view domain detail with Moderation and Crawlers tabs', async ({ page }) => {
    await navigateTo(page, `/domain/${detailHostname}`)

    await expect(page).toHaveURL(`/domain/${detailHostname}`)

    // Check hostname heading
    await expect(page.getByRole('heading', { level: 1 })).toContainText(detailHostname)

    // Click the Moderation menubar item to reveal moderation controls
    const moderationTab = page.getByTestId('domain-tab-moderation')
    await moderationTab.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await moderationTab.click()
    await expect(moderationTab).toHaveAttribute('data-active', 'true')
    await expect(moderationTab).toHaveAttribute('aria-current', 'page')

    // Moderation controls should be visible with interactive switches
    await expect(page.getByTestId('hostname-moderation-controls')).toBeVisible()
    await expect(page.getByTestId('hostname-blocked-switch')).toBeVisible()
    await page.getByTestId('hostname-blocked-switch').click()
    await expect(page.getByTestId('hostname-moderation-controls-block-hostname')).toBeVisible()
    await page.getByRole('alertdialog').press('Escape')
    await expect(page.getByTestId('hostname-crawlable-switch')).toBeVisible()
    await expect(page.getByTestId('hostname-link-rel-follow-switch')).toBeVisible()

    // Click the Crawlers menubar item to reveal crawler info
    const crawlersTab = page.getByTestId('domain-tab-crawlers')
    await crawlersTab.scrollIntoViewIfNeeded()
    await waitForBelowFoldHydration(page)
    await crawlersTab.click()
    await expect(crawlersTab).toHaveAttribute('data-active', 'true')
    await expect(crawlersTab).toHaveAttribute('aria-current', 'page')

    // Check crawlers section
    const crawlersHeading = page.getByRole('heading', { level: 2 }).filter({ hasText: 'Crawlers' })
    await expect(crawlersHeading).toBeVisible()
    await expect(
      page.getByTestId('domain-crawler-description').filter({ hasText: 'Owned domain crawler' }),
    ).toBeVisible()
  })

  test('should navigate between domain list and detail', async ({ page }) => {
    await navigateTo(page, '/domains')
    await waitForBelowFoldHydration(page)

    await page.getByRole('searchbox', { name: 'Search domains' }).pressSequentially(detailHostname)
    await page.getByTestId('domains-search-submit').click()
    await expect(page).toHaveURL(`/domains?query=${detailHostname}`)

    // Go to detail
    const detailLink = page.getByRole('link', { name: detailHostname, exact: true })
    await expect(detailLink).toBeVisible()
    await detailLink.click()
    await expect(page).toHaveURL(`/domain/${detailHostname}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(detailHostname)

    // Back to list
    await page.goBack()
    await expect(page).toHaveURL(`/domains?query=${detailHostname}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Domains')
  })
})
