import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { withCleanUser } from '../../helpers/auth.mts'

import { createDataRequest } from '../../../backend/services/account-data-requests/create.mts'
import { markDataRequestProcessing } from '../../../backend/services/account-data-requests/update.mts'
import { markDataRequestReady } from '../../../backend/services/account-data-requests/complete.mts'
import { expireUserDataRequestForTest } from '../../../backend/test-helpers/entities/account-data-requests.mts'

test.describe('My Data', () => {
  test.use({ storageState: AUTH_STATE })

  test('displays data management page', async ({ page }) => {
    await navigateTo(page, '/my/data')
    await page.waitForLoadState('load')

    await expect(page.getByTestId('delete-account-section-heading')).toBeVisible()
  })

  test('shows export and delete account privacy controls', async ({ page }) => {
    await navigateTo(page, '/my/data')

    await expect(page.getByTestId('data-export-section-heading')).toBeVisible()
    await page.getByTestId('delete-account-open-dialog').click()
    await expect(page.getByTestId('delete-account-dialog-description')).toBeVisible()
    await expect(page.getByTestId('delete-account-confirmation-input')).toBeVisible()
    await expect(page.getByTestId('delete-account-confirm-button')).toBeDisabled()
    await page.getByTestId('delete-account-cancel-button').click()
  })

  test('offers a data export request without console errors when none exists', async ({ page }) => {
    const consoleErrors: string[] = []
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push(message.text())
    })
    await withCleanUser(page)
    await navigateTo(page, '/my/data')

    await expect(page.getByTestId('data-request-section-request-export')).toBeVisible()
    expect(consoleErrors).toStrictEqual([])
  })

  test('offers a new data export request after the previous export expired', async ({ page }) => {
    const user = await withCleanUser(page)
    const request = await createDataRequest(user.id, user.id)
    await markDataRequestProcessing(request.id)
    await markDataRequestReady(request.id, `${request.id}.zip`, new Date(Date.now() + 60_000))
    await expireUserDataRequestForTest(request.id)
    await navigateTo(page, '/my/data')

    await expect(page.getByTestId('data-request-section-request-data-export')).toBeVisible()
  })

  test('unauthenticated user is redirected to login', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/my/data')
    await expect(page).toHaveURL('/login')
  })
})
