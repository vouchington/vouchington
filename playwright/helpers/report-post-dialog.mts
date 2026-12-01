import { expect, type Locator, type Page } from './test.mts'
import { navigateTo, waitForBelowFoldHydration } from 'vouchington-tooling/playwright'

type PostReportReason = 'spam' | 'harassment'

interface SubmittedPostReport {
  dialog: Locator
  status: number
}

function getReasonRadio(dialog: Locator, reason: PostReportReason): Locator {
  switch (reason) {
    case 'spam':
      return dialog.getByTestId('report-reason-spam')
    case 'harassment':
      return dialog.getByTestId('report-reason-harassment')
  }
}

/**
 * Opens a post detail page, submits a report through the UI dialog, and returns the dialog locator
 * and POST /api/v1/reports status code for assertions in the calling test body.
 */
export async function submitPostReportViaDialog(
  page: Page,
  postSlug: string,
  reason: PostReportReason,
): Promise<SubmittedPostReport> {
  await navigateTo(page, `/discussion/${postSlug}`)
  await waitForBelowFoldHydration(page)

  const overflowTrigger = page.getByTestId('post-detail-overflow-trigger')
  await expect(overflowTrigger).toBeEnabled()
  await overflowTrigger.click()
  await page.getByTestId('report-menu-item').click()

  const dialog = page.getByTestId('report-dialog')
  await getReasonRadio(dialog, reason).click()

  const reportCreated = page.waitForResponse(
    response =>
      response.url().includes('/api/v1/reports') && response.request().method() === 'POST',
  )
  await dialog.getByTestId('report-submit').click()
  const response = await reportCreated
  return { dialog, status: response.status() }
}
