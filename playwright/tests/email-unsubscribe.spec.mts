import { navigateTo, reloadPage } from '../helpers/hydration.mts'
import { expect, test } from '../helpers/test.mts'
import { loginAsUser } from '../helpers/auth.mts'
import {
  createEmailUnsubscribeUrl,
  getEmailPreferences,
} from '../../backend/services/users/email-preferences.mts'
import { createTestUser } from '../../backend/test-helpers/index.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'

test.describe('Email unsubscribe', () => {
  test('unsubscribes via an email link without auth, shows confirmation, and updates notification settings', async ({
    page,
  }) => {
    const user = requireTestValue(
      await createTestUser({ username: `pw-unsub-${randomSuffix()}` }),
      'Failed to create user',
    )
    const unsubscribeUrl = new URL(createEmailUnsubscribeUrl(user.id, 'outcome_emails'))

    await page.context().clearCookies()
    // ast-grep-ignore: playwright-no-query-string-navigation -- emailed unsubscribe link with ?token= is the deep-link feature under test
    await navigateTo(page, `${unsubscribeUrl.pathname}${unsubscribeUrl.search}`)

    const unsubscribeButton = page.getByTestId('public-email-unsubscribe-button')
    await expect(unsubscribeButton).toBeVisible()
    await expect(unsubscribeButton).toBeEnabled()
    await expect(unsubscribeButton).toHaveText('Unsubscribe')

    const unsubscribeResponsePromise = page.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        response.url().includes('/api/v1/email-unsubscribe') &&
        response.status() === 200,
    )
    await unsubscribeButton.click()
    await unsubscribeResponsePromise

    await expect(unsubscribeButton).toBeDisabled()
    await expect(unsubscribeButton).toHaveText('Unsubscribed')
    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Unsubscribed',
    )

    expect((await getEmailPreferences(user.id)).is_engagement_emails_enabled).toBe(false)

    await loginAsUser(page, user.id)
    const inboxReadyPromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/my/notifications/unread') &&
        response.request().method() === 'GET' &&
        response.status() === 200,
    )
    await reloadPage(page)
    await inboxReadyPromise

    const inboxOpenButton = page.getByTestId('inbox-open-button')
    await expect(inboxOpenButton).toBeVisible()
    await expect(inboxOpenButton).toBeEnabled()
    await inboxOpenButton.click()

    const viewAllButton = page.getByTestId('inbox-view-all-button')
    await expect(viewAllButton).toBeVisible()
    await expect(viewAllButton).toBeEnabled()
    await viewAllButton.click()

    const settingsLink = page.getByTestId('notification-settings-link')
    await expect(settingsLink).toBeVisible()
    await expect(settingsLink).toBeEnabled()
    await settingsLink.click()

    await expect(page).toHaveURL('/my/notification-settings')
    await expect(page.getByTestId('engagement-emails-toggle')).toHaveAttribute(
      'data-state',
      'unchecked',
    )
  })

  test.describe('Invalid unsubscribe token', () => {
    test.use({
      allowErrorToasts:
        'Submits an invalid unsubscribe token on purpose, which shows an error toast',
    })

    test('rejects an invalid unsubscribe token with an error toast', async ({ page }) => {
      await page.context().clearCookies()
      // ast-grep-ignore: playwright-no-query-string-navigation -- invalid ?token= deep link is the failure path under test
      await navigateTo(page, '/email/unsubscribe?token=invalid')

      const unsubscribeButton = page.getByTestId('public-email-unsubscribe-button')
      await expect(unsubscribeButton).toBeVisible()
      await expect(unsubscribeButton).toBeEnabled()

      const invalidResponsePromise = page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          response.url().includes('/api/v1/email-unsubscribe') &&
          response.status() === 400,
      )
      await unsubscribeButton.click()
      await invalidResponsePromise

      await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible()
      await expect(unsubscribeButton).toBeEnabled()
      await expect(unsubscribeButton).toHaveText('Unsubscribe')
    })
  })
})
