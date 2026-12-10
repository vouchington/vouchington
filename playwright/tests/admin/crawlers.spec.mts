import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import {
  deleteTestCrawlerFixture,
  insertTestCrawler,
  insertTestUrlHostname,
} from '../../../backend/test-helpers/index.mts'

import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'

// Seeded crawler for read-only tests
const SEEDED_CRAWLER_ID = '019c64e6-3000-7000-8000-000000000001'

async function seedMutableCrawler(cleanup: AsyncDisposableStack) {
  const suffix = randomSuffix()
  const hostname = `pw-crawler-${suffix}.example.net`
  const description = `Mutable test crawler ${suffix}`
  const hostnameId = await insertTestUrlHostname({ hostname })
  cleanup.defer(() => deleteTestCrawlerFixture(hostnameId))
  const id = await insertTestCrawler({ hostnameId, description })
  return { id, description, hostname }
}

test.describe('Admin Crawlers list', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('should show crawlers list page with heading and table', async ({ page }) => {
    await navigateTo(page, '/crawlers')

    await expect(page.getByTestId('crawlers-list-heading')).toBeVisible()
    await expect(page.getByTestId('crawlers-table')).toBeVisible()
    await expect(page.getByTestId('crawler-row').first()).toBeVisible()
  })

  test('should redirect unauthenticated users from crawlers list', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/crawlers')
    await expect(page).toHaveURL('/')
  })

  test('should open crawler details and edit from the hostname row', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { id, hostname } = await seedMutableCrawler(cleanup)
    await navigateTo(page, '/crawlers')

    await page.getByTestId('crawler-row').filter({ hasText: hostname }).click()
    await expect(page).toHaveURL(`/crawler/${id}`)
    await expect(page.getByTestId('crawler-detail-heading')).toBeVisible()

    await page.getByTestId('crawler-edit-link').click()
    await expect(page).toHaveURL(`/crawler/${id}/edit`)
    await expect(page.getByTestId('crawler-edit-heading')).toBeVisible()
  })
})

test.describe('Admin Crawlers', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  async function waitForCrawlerEditHydration(page: Page) {
    await page.locator('form[data-hydrated="true"]').waitFor()
  }

  test('should redirect unauthenticated users to home', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, `/crawler/${SEEDED_CRAWLER_ID}`)
    await expect(page).toHaveURL('/')
  })

  test('should allow admin to view crawler detail', async ({ page }) => {
    await navigateTo(page, `/crawler/${SEEDED_CRAWLER_ID}`)

    await expect(page.getByTestId('crawler-detail-heading')).toContainText('Crawler Details')
    const details = page.locator('dl')
    await expect(details).toContainText('Example.com crawler')
    await expect(details).toContainText('fetch')
    await expect(details).toContainText('.ads')
    await expect(details).toContainText('.sidebar')
    await expect(page.getByTestId('crawler-edit-link')).toBeVisible()

    // Layout: page is constrained by PageWithAside wrapper (no full-bleed content)
    const pageWrapper = page.getByTestId('page-content-wrapper')
    await expect(pageWrapper).toBeVisible()
  })

  test('should navigate to crawler edit page', async ({ page }) => {
    await navigateTo(page, `/crawler/${SEEDED_CRAWLER_ID}/edit`)
    await waitForCrawlerEditHydration(page)

    await expect(page.getByTestId('crawler-edit-heading')).toContainText('Edit Crawler')
    await expect(page.getByTestId('crawler-description-input')).toBeVisible()
    await expect(page.getByTestId('crawler-type-select')).toBeVisible()
    await expect(page.getByTestId('crawler-priority-input')).toBeVisible()
    await expect(page.getByTestId('crawler-css-selectors-to-remove-input')).toBeVisible()
    await expect(page.getByTestId('crawler-link-text-content-to-remove-input')).toBeVisible()
    await expect(page.getByTestId('crawler-link-hrefs-to-remove-input')).toBeVisible()
  })

  test('should keep crawler detail accessible after a reload', async ({ page }) => {
    await navigateTo(page, `/crawler/${SEEDED_CRAWLER_ID}`)

    await reloadPage(page)

    await expect(page.getByTestId('crawler-detail-heading')).toContainText('Crawler Details')
    await expect(page.getByTestId('crawler-edit-link')).toBeVisible()
  })

  test('should update crawler description', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { id: crawlerId } = await seedMutableCrawler(cleanup)
    await navigateTo(page, `/crawler/${crawlerId}/edit`)
    await waitForCrawlerEditHydration(page)

    await page.getByTestId('crawler-description-input').fill('Updated crawler description')

    await page.getByTestId('crawler-save-button').click()
    await page.waitForURL(`/crawler/${crawlerId}`)

    await expect(page.locator('dl')).toContainText('Updated crawler description')
  })

  test('should cancel crawler edit', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { id: crawlerId, description } = await seedMutableCrawler(cleanup)
    await navigateTo(page, `/crawler/${crawlerId}`)

    await page.getByRole('link', { name: 'Edit Crawler' }).click()
    await expect(page).toHaveURL(`/crawler/${crawlerId}/edit`)
    await waitForCrawlerEditHydration(page)

    // Type a change that must NOT survive a cancel.
    await page.getByTestId('crawler-description-input').fill('Description that must not be saved')

    await page.getByTestId('crawler-cancel-link').click()
    await expect(page).toHaveURL(`/crawler/${crawlerId}`)

    await expect(page.locator('dl')).toContainText(description)
  })

  test('should update crawler type', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { id: crawlerId } = await seedMutableCrawler(cleanup)
    await navigateTo(page, `/crawler/${crawlerId}/edit`)
    await waitForCrawlerEditHydration(page)

    await page.getByTestId('crawler-type-select').click()
    const option = page.getByRole('option').filter({ hasText: /automation/i })
    await option.click()
    await page.getByTestId('crawler-save-button').click()
    await page.waitForURL(`/crawler/${crawlerId}`)

    await expect(page.locator('dl')).toContainText('automation')
  })

  test('should update CSS selectors', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { id: crawlerId } = await seedMutableCrawler(cleanup)
    await navigateTo(page, `/crawler/${crawlerId}/edit`)
    await waitForCrawlerEditHydration(page)

    await page.getByTestId('crawler-css-selectors-to-remove-input').fill('.header\n.footer')
    await page.getByTestId('crawler-save-button').click()
    await page.waitForURL(`/crawler/${crawlerId}`)

    const details = page.locator('dl')
    await expect(details).toContainText('.header')
    await expect(details).toContainText('.footer')
  })
})
