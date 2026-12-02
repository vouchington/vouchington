import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'

test.describe('PostgreSQL Dashboard', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test.beforeEach(async ({ page }) => {
    await navigateTo(page, '/admin/postgresql', { waitUntil: 'load' })
  })

  test('displays page title', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toContainText('PostgreSQL')
  })

  test('shows migration status card', async ({ page }) => {
    await expect(page.getByTestId('migration-status-title')).toBeVisible()
  })

  test('shows action buttons', async ({ page }) => {
    await expect(page.getByTestId('postgresql-run-migrations')).toBeVisible()
    await expect(page.getByTestId('postgresql-run-views')).toBeVisible()
    await expect(page.getByTestId('postgresql-run-config-driven')).toBeVisible()
  })

  test('has a refresh button', async ({ page }) => {
    const refreshButton = page.getByTestId('postgresql-header-refresh')
    await expect(refreshButton).toBeVisible()
    await expect(refreshButton).toBeEnabled()
    const responsePromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/admin/postgresql/migrations') &&
        response.request().method() === 'GET',
    )
    await refreshButton.click()
    const response = await responsePromise
    expect(response.ok()).toBe(true)
    await expect(page.getByTestId('migration-status-title')).toBeVisible()
  })

  test('shows Create Partitions button', async ({ page }) => {
    await expect(page.getByTestId('postgresql-partition-create')).toBeVisible()
    const buttons = page.locator('button')
    await expect(buttons.filter({ hasText: 'Create Partitions' })).toBeVisible()
  })

  test('shows Cleanup Partitions button', async ({ page }) => {
    await expect(page.getByTestId('postgresql-partition-cleanup')).toBeVisible()
    const buttons = page.locator('button')
    await expect(buttons.filter({ hasText: 'Cleanup Partitions' })).toBeVisible()
  })

  test('Create Partitions button opens confirmation dialog', async ({ page }) => {
    const buttons = page.locator('button')
    await expect(buttons.filter({ hasText: 'Run Migrations' })).toBeVisible()
    await buttons.filter({ hasText: 'Create Partitions' }).click()
    await expect(page.getByRole('alertdialog')).toBeVisible()
    await expect(page.getByTestId('partition-confirm-dialog-confirm')).toBeVisible()
  })

  test('Cleanup Partitions button opens confirmation dialog', async ({ page }) => {
    const buttons = page.locator('button')
    await expect(buttons.filter({ hasText: 'Run Migrations' })).toBeVisible()
    await buttons.filter({ hasText: 'Cleanup Partitions' }).click()
    await expect(page.getByRole('alertdialog')).toBeVisible()
  })

  test('triggers Sync Articles and displays completion summary', async ({ page }) => {
    const syncButton = page.getByTestId('sync-articles-button')
    await expect(syncButton).toBeVisible()
    await waitForBelowFoldHydration(page)
    await syncButton.scrollIntoViewIfNeeded()

    await page.route('**/api/v1/admin/article-syncs/*/stream', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: 'event: status\ndata: {"status":"completed","result":{"results":[],"summary":{"created":1,"updated":2,"skipped":3,"errored":0}}}\n\n',
      }),
    )

    const syncResponse = page.waitForResponse(
      res => res.url().endsWith('/api/v1/article-syncs') && res.request().method() === 'POST',
    )
    await syncButton.click()
    expect((await syncResponse).status()).toBe(202)

    await expect(
      page
        .locator('[data-sonner-toast]')
        .filter({ hasText: 'Articles synced: 1 created, 2 updated, 3 skipped' }),
    ).toBeVisible()
    await expect(page.getByText('1 created, 2 updated, 3 unchanged, 0 errors')).toBeVisible()
    await expect(syncButton).toBeEnabled()
  })
})

test.describe('PostgreSQL loading spinner', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('renders spinner while initial status requests are pending, then refreshes', async ({
    page,
  }) => {
    const gate = Promise.withResolvers<void>()
    await page.route('**/api/v1/admin/postgresql/migrations', async route => {
      await gate.promise
      await route.continue()
    })
    await page.route('**/api/v1/admin/postgresql/stream', async route => {
      await gate.promise
      await route.continue()
    })

    await navigateTo(page, '/admin/postgresql')

    await expect(page.getByTestId('spinner')).toBeVisible()
    gate.resolve()
    await expect(page.getByTestId('migration-status-title')).toBeVisible()
    await expect(page.getByTestId('spinner')).toBeHidden()

    await page.unroute('**/api/v1/admin/postgresql/migrations')
    await page.unroute('**/api/v1/admin/postgresql/stream')

    const refreshPromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/admin/postgresql/migrations') &&
        response.request().method() === 'GET',
    )
    await page.getByTestId('postgresql-header-refresh').click()
    const refreshResponse = await refreshPromise
    expect(refreshResponse.ok()).toBe(true)
  })
})
