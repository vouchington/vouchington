import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { updateEmailPreferences } from '../../../backend/services/users/email-preferences.mts'

const DAYS_OF_WEEK = [1, 2, 3, 4, 5, 6, 7] as const

function parsePatchPayload(
  method: string,
  url: string,
  postData: string | null,
): Record<string, unknown> | null {
  if (method !== 'PATCH' || !url.includes('/api/v1/my/email-preferences') || !postData) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(postData)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

test.describe('My Notification Settings', () => {
  test('toggles engagement emails, switches moderation cadence to selected days, and persists across reload', async ({
    page,
  }) => {
    const user = await withCleanUser(page)
    await updateEmailPreferences(user.id, { moderation_email_timezone: 'America/New_York' })
    await navigateTo(page, '/my/notification-settings')

    await expect(page).toHaveURL('/my/notification-settings')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Notifications')

    const engagementToggle = page.getByTestId('engagement-emails-toggle')
    const moderationToggle = page.getByTestId('moderation-emails-toggle')
    const cadenceSelect = page.getByTestId('moderation-email-cadence-select')
    const timeInput = page.getByTestId('moderation-email-time-input')
    const timezoneSelect = page.getByTestId('moderation-email-timezone-select')

    await expect(engagementToggle).toBeVisible()
    await expect(engagementToggle).toBeEnabled()
    await expect(engagementToggle).toHaveAttribute('data-state', 'checked')
    await expect(moderationToggle).toBeVisible()
    await expect(cadenceSelect).toBeVisible()
    await expect(timeInput).toBeVisible()
    await expect(timezoneSelect).toBeVisible()
    for (const day of DAYS_OF_WEEK) {
      await expect(page.getByTestId(`moderation-email-day-${day}`)).toHaveCount(0)
    }

    const engagementPatchPromise = page.waitForResponse(response => {
      const payload = parsePatchPayload(
        response.request().method(),
        response.url(),
        response.request().postData(),
      )
      return payload?.is_engagement_emails_enabled === false && response.status() === 200
    })
    await engagementToggle.click()
    await engagementPatchPromise

    await expect(engagementToggle).toHaveAttribute('data-state', 'unchecked')
    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Notification setting updated',
    )

    await expect(cadenceSelect).toBeEnabled()
    const cadencePatchPromise = page.waitForResponse(response => {
      const payload = parsePatchPayload(
        response.request().method(),
        response.url(),
        response.request().postData(),
      )
      return payload?.moderation_email_cadence === 'selected_days' && response.status() === 200
    })
    await cadenceSelect.click()
    const selectedDaysOption = page.getByRole('option', { name: 'Selected days' })
    await expect(selectedDaysOption).toBeVisible()
    await selectedDaysOption.click()
    await cadencePatchPromise

    for (const day of DAYS_OF_WEEK) {
      await expect(page.getByTestId(`moderation-email-day-${day}`)).toBeVisible()
    }

    await reloadPage(page)

    await expect(engagementToggle).toHaveAttribute('data-state', 'unchecked')
    await expect(cadenceSelect).toContainText('Selected days')
    await expect(page.getByTestId('moderation-email-day-1')).toBeVisible()
  })

  test.describe('Failed notification settings load', () => {
    test.use({
      allowErrorToasts:
        'The test injects a failing preferences load on purpose, which shows the "Failed to load notification settings" error toast',
      expectedServerErrors: [
        { pattern: /\/email-preferences/, reason: 'Mocked 500 asserts the retry state' },
      ],
    })

    test('retries loading notification settings after an initial failure', async ({ page }) => {
      const user = await withCleanUser(page)
      await updateEmailPreferences(user.id, { moderation_email_timezone: 'America/New_York' })

      let failNextGet = true
      await page.route('**/api/v1/my/email-preferences', route => {
        if (route.request().method() === 'GET' && failNextGet) {
          failNextGet = false
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Injected failure' }),
          })
        }
        return route.continue()
      })

      await navigateTo(page, '/my/notification-settings')

      await expect(page.locator('[data-sonner-toast][data-type="error"]')).toContainText(
        'Failed to load notification settings',
      )
      const retryButton = page.getByTestId('notification-settings-form-retry')
      await expect(retryButton).toBeVisible()
      await expect(retryButton).toBeEnabled()

      const retryResponsePromise = page.waitForResponse(
        response =>
          response.request().method() === 'GET' &&
          response.url().includes('/api/v1/my/email-preferences') &&
          response.status() === 200,
      )
      await retryButton.click()
      await retryResponsePromise

      await expect(page.getByTestId('engagement-emails-toggle')).toBeVisible()
      await expect(retryButton).toHaveCount(0)
    })
  })
})

test.describe('Changing moderation weekdays in two sessions', () => {
  test.use({ allowErrorToasts: 'The stale selection must be rejected' })

  test('adding Friday cannot silently restore Monday', async ({ page, withMonitoredPage }) => {
    const user = await withCleanUser(page)
    await updateEmailPreferences(user.id, {
      is_moderation_emails_enabled: true,
      moderation_email_timezone: 'UTC',
      moderation_email_cadence: 'selected_days',
      moderation_email_days_of_week: [1, 2, 3],
    })
    await navigateTo(page, '/my/notification-settings')
    const monday = page.getByTestId('moderation-email-day-1')
    await expect(monday).toBeChecked()
    await withMonitoredPage(async older => {
      await loginAsUser(older, user.id)
      await navigateTo(older, '/my/notification-settings')
      const friday = older.getByTestId('moderation-email-day-5')
      await expect(older.getByTestId('moderation-email-day-1')).toBeChecked()
      await monday.click()
      await expect(page.getByText('Notification setting updated')).toBeVisible()
      const release = Promise.withResolvers<void>()
      const endpoint = '**/api/v1/my/email-preferences'
      await older.route(endpoint, async route => {
        if (route.request().method() === 'GET') await release.promise
        await route.continue()
      })
      try {
        const refreshing = older.waitForRequest(
          request =>
            request.method() === 'GET' && request.url().endsWith('/api/v1/my/email-preferences'),
        )
        await friday.click()
        await refreshing
        await expect(
          older.getByText('Your email days changed elsewhere. Review the selection and try again.'),
        ).toBeVisible()
        await expect(friday).not.toBeChecked()
        await expect(friday).toBeDisabled()
        await expect(older.getByTestId('engagement-emails-toggle')).toBeEnabled()
      } finally {
        release.resolve()
      }
      await expect(older.getByTestId('moderation-email-day-1')).not.toBeChecked()
      await friday.click()
      await expect(older.getByText('Notification setting updated')).toBeVisible()
    })
    await reloadPage(page)
    await expect(monday).not.toBeChecked()
    await expect(page.getByTestId('moderation-email-day-5')).toBeChecked()
  })
})
