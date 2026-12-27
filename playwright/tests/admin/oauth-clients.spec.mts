import { navigateTo, waitForBelowFoldHydration } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import {
  deleteTestOAuthClients,
  insertTestOAuthClientPage,
  revokeTestOAuthClient,
} from '@voucha/test-helpers/entities/oauth-client-management'
import {
  createOwnedOAuthApp,
  updateOwnedOAuthApp,
} from '../../../backend/services/oauth-authorization-server/app-management.mts'
import { randomTestOAuthRedirectUri } from '@voucha/test-helpers/services/oauth-authorization-server/test-support'

async function registerOwnedApp(cleanup: AsyncDisposableStack) {
  const { id: ownerId } = await createTestUser()
  const { oauth_app } = await createOwnedOAuthApp(ownerId, {
    client_name: `Playwright OAuth app ${randomSuffix()}`,
    redirect_uris: [randomTestOAuthRedirectUri()],
    scopes: ['mcp.user:read'],
  })
  cleanup.defer(() => revokeTestOAuthClient(oauth_app.id))
  return { app: oauth_app, ownerId }
}

// Key rows on the client id: the name can change, and a list refresh then re-renders the row.
function clientRow(page: Page, clientId: string) {
  return page.getByTestId('admin-oauth-client-row').filter({ hasText: clientId })
}

function waitForVerificationChange(page: Page, method: 'PUT' | 'DELETE') {
  return page.waitForResponse(
    response =>
      response.url().includes('/api/v1/admin/oauth-clients/') &&
      response.url().endsWith('/verification') &&
      response.request().method() === method,
  )
}

test.describe('Admin OAuth Clients', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('keeps verification filter links on one row at desktop width and outside scroll region empty states', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await navigateTo(page, '/admin/oauth-clients')
    await page
      .getByRole('group', { name: 'Verification status' })
      .getByRole('link', { name: 'Verified', exact: true })
      .click()
    await expect(page).toHaveURL(/verification=verified/)

    const filterLinks = page.getByRole('group', { name: 'Verification status' }).getByRole('link')
    await expect(filterLinks).toHaveCount(3)
    const boxes = await filterLinks.evaluateAll(nodes =>
      nodes.map(node => {
        const rect = node.getBoundingClientRect()
        return { top: Math.round(rect.top), bottom: Math.round(rect.bottom) }
      }),
    )
    expect(boxes.map(box => box.top)).toStrictEqual([boxes[0]!.top, boxes[0]!.top, boxes[0]!.top])
    await expect(
      page
        .getByRole('region', { name: 'OAuth Apps' })
        .getByText('No OAuth apps match this filter.'),
    ).toHaveCount(0)
  })

  test('shows both pagination links for an owned-app list spanning pages', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const owner = await createTestUser()
    const ids = await insertTestOAuthClientPage(owner.id)
    cleanup.defer(() => deleteTestOAuthClients(ids))
    await navigateTo(page, '/admin/oauth-clients')
    const allFilter = page
      .getByRole('group', { name: 'Verification status' })
      .getByRole('link', { name: 'All', exact: true })
    await expect(allFilter).toBeVisible()
    await allFilter.click()
    await expect(page).toHaveURL(/\/admin\/oauth-clients\?verification=all$/)
    await expect(allFilter).toHaveAttribute('aria-current', 'page')
    await page.waitForLoadState('load')
    await waitForBelowFoldHydration(page)
    const next = page.getByTestId('admin-pagination-next')
    await expect(next).toBeVisible()
    await next.click()
    await expect(page.getByTestId('admin-pagination-previous')).toBeVisible()
  })

  test('verifies an owned app and removes the verification', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { app } = await registerOwnedApp(cleanup)
    await navigateTo(page, '/admin/oauth-clients')
    await expect(page.getByTestId('admin-oauth-clients-heading')).toContainText('OAuth')

    const row = clientRow(page, app.client_id)
    await expect(row).toContainText(app.client_id)
    await expect(row).toContainText('mcp.user:read')
    await expect(row).toContainText('Unverified')
    await expect(row.getByTestId('oauth-client-verification-row-user-link')).toBeVisible()

    const verification = waitForVerificationChange(page, 'PUT')
    await row.getByTestId('admin-oauth-client-verification-button').click()
    expect((await verification).status()).toBe(200)
    // The refresh after the write drops the verified app from the unverified list.
    await expect(row).toHaveCount(0)

    await page.getByTestId('admin-oauth-clients-filter-verified').click()
    await expect(page).toHaveURL(/verification=verified/)
    const verifiedRow = clientRow(page, app.client_id)
    await expect(verifiedRow).toContainText('Verified')
    await expect(verifiedRow.getByTestId('admin-oauth-client-verification-button')).toContainText(
      'Remove',
    )

    const removal = waitForVerificationChange(page, 'DELETE')
    await verifiedRow.getByTestId('admin-oauth-client-verification-button').click()
    expect((await removal).status()).toBe(204)
    await expect(verifiedRow).toHaveCount(0)

    await page.getByTestId('admin-oauth-clients-filter-all').click()
    await expect(page).toHaveURL(/verification=all/)
    const allRow = clientRow(page, app.client_id)
    await expect(allRow).toContainText('Unverified')
    await expect(allRow.getByTestId('admin-oauth-client-verification-button')).toContainText(
      'Verify',
    )
  })

  test.describe('Verification of a renamed app', () => {
    test.use({
      allowErrorToasts:
        'The test verifies an app renamed after the page loaded on purpose, which shows the "OAuth client name or redirect URIs changed" error toast',
    })

    test('refuses to verify an app renamed after the page loaded', async ({ page }) => {
      await using cleanup = new AsyncDisposableStack()
      const { app, ownerId } = await registerOwnedApp(cleanup)
      await navigateTo(page, '/admin/oauth-clients')
      await expect(page.getByTestId('admin-oauth-clients-filter-unverified')).toBeVisible()
      await page
        .getByRole('group', { name: 'Verification status' })
        .getByRole('link', { name: 'Unverified', exact: true })
        .click()
      await expect(page).toHaveURL(/\/admin\/oauth-clients\?verification=unverified$/)
      await page.waitForLoadState('load')
      await waitForBelowFoldHydration(page)
      const row = clientRow(page, app.client_id)
      await expect(row).toBeVisible()

      const renamed = `Renamed Playwright OAuth app ${randomSuffix()}`
      await updateOwnedOAuthApp(ownerId, app.id, { client_name: renamed })

      const verification = waitForVerificationChange(page, 'PUT')
      await row.getByTestId('admin-oauth-client-verification-button').click()
      expect((await verification).status()).toBe(409)
      await expect(
        page.locator('[data-sonner-toast]').filter({ hasText: 'name or redirect URIs changed' }),
      ).toBeVisible()
      // The refused verification re-fetches the list, so the same app now shows its new name.
      await expect(row).toContainText(renamed)
      await expect(row).toContainText('Unverified')
      await expect(row.getByTestId('admin-oauth-client-verification-button')).toContainText(
        'Verify',
      )
    })
  })
})
