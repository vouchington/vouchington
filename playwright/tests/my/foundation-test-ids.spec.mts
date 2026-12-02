import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from 'vouchington-tooling/playwright'
import { invalidate } from '../../../backend/services/entity-cache/invalidate.mts'
import { setUserVerificationFields } from '../../../backend/test-helpers/entities/identity-verification.mts'

const DAY_MS = 24 * 60 * 60 * 1000

test.describe('My foundation test ids', () => {
  test('requests a data export and exposes the download link once SSE reports ready', async ({
    page,
  }) => {
    const now = Date.now()
    await withCleanUser(page)

    let exportRequested = false
    let createdRequestId = '00000000-0000-7000-8000-000000000001'

    // Intercept the live SSE completion and refresh so the ready download link renders
    // without requiring live S3 signing credentials in the uncredentialed Playwright stack.
    await page.route('**/api/v1/users/*/data-request/stream*', route =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `event: status\ndata: ${JSON.stringify({ status: 'ready', download_url: '/exports/export.zip' })}\n\n`,
      }),
    )
    await page.route('**/api/v1/users/*/data-request', async route => {
      if (route.request().method() === 'POST') {
        const response = await route.fetch()
        try {
          const body = (await response.json()) as { id?: string }
          if (body.id) createdRequestId = body.id
        } catch {
          // Keep fallback request id when response body is not JSON.
        }
        exportRequested = true
        await route.fulfill({ response })
        return
      }
      if (!exportRequested) {
        await route.continue()
        return
      }
      await route.fulfill({
        json: {
          id: createdRequestId,
          status: 'ready',
          created_at: new Date(now).toISOString(),
          expires_at: new Date(now + 7 * DAY_MS).toISOString(),
          download_url: '/exports/export.zip',
        },
      })
    })

    await navigateTo(page, '/my/data')

    const requestButton = page.getByTestId('data-request-section-request-export')
    await expect(requestButton).toBeVisible()
    await expect(requestButton).toBeEnabled()

    const createRequestPromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/users/') &&
        response.url().endsWith('/data-request') &&
        response.request().method() === 'POST',
    )
    await requestButton.click()
    const createResponse = await createRequestPromise
    expect(createResponse.status()).toBeLessThan(400)

    const downloadLink = page.getByTestId('data-export-download')
    await expect(downloadLink).toBeVisible()
    await expect(downloadLink).toHaveAttribute('download', 'export.zip')
  })

  test(
    'a duplicate government id exposes the contact support link',
    { tag: '@smoke' },
    async ({ page }) => {
      const user = await withCleanUser(page)
      await setUserVerificationFields(user.id, { verificationStatus: 'duplicate_id' })
      await invalidate.users(user.id)
      await navigateTo(page, '/my/identity-verification')

      // mailto:support@voucha.ai invokes an external mail client and there are no other interactive controls in duplicate_id state.
      const contactSupportLink = page.getByTestId('identity-verification-contact-support')
      await expect(contactSupportLink).toBeVisible()
      await expect(contactSupportLink).toHaveAttribute('href', 'mailto:support@voucha.ai')
    },
  )
})
