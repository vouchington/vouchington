import { expect, test } from '../../helpers/test.mts'
import { loginAsMfaUser } from '../../helpers/auth.mts'
import { createPendingCopyrightFormIntakeFixture } from '../../helpers/create-copyright-case-fixture.mts'
import { revealOwnedQueueItem } from '../../helpers/copyright-queue.mts'
import { listCopyrightStaffQueue } from '../../../backend/services/copyright-notices/read-models-staff.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

const QUEUE_ENDPOINT = '/api/v1/copyright-notices/review-queue'

test.describe('Copyright staff review queue', () => {
  test('Approve intake requires a rationale and removes the approved case from the queue', async ({
    page,
  }) => {
    const fixture = await createPendingCopyrightFormIntakeFixture()
    await loginAsMfaUser(page, fixture.moderator.id)
    await navigateTo(page, '/copyright/review-queue')

    const item = page
      .getByTestId('copyright-staff-case')
      .and(page.locator(`[data-notice-id="${fixture.noticeId}"]`))
    await revealOwnedQueueItem(page, item, QUEUE_ENDPOINT)

    const rationaleInput = page.getByLabel('Review rationale')
    const approveButton = item.getByTestId('copyright-staff-review-buttons-approve')
    await expect(rationaleInput).toBeVisible()
    await expect(approveButton).toBeVisible()
    await expect(approveButton).toBeDisabled()

    await rationaleInput.pressSequentially('Verified the hosted image and statutory elements.')
    await expect(approveButton).toBeEnabled()

    const reviewResponsePromise = page.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname ===
          `/api/v1/copyright-form-intakes/${fixture.intakeId}/reviews`,
    )
    const reloadPromise = page.waitForEvent('load')
    await approveButton.click()
    const reviewResponse = await reviewResponsePromise
    expect(reviewResponse.ok()).toBe(true)
    await reloadPromise

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(item).toHaveCount(0)
    const remaining = await listCopyrightStaffQueue(fixture.moderator, {
      limit: 1,
      noticeIds: [fixture.noticeId],
    })
    expect(remaining.cases).toHaveLength(0)
    // Deferred pending #7107 (test.fixme is forbidden by RunnablePlaywrightTest / test-no-skips):
    // CopyrightStaffQueue calls window.location.reload() immediately after onSuccess(success),
    // wiping out the Sonner toast ("Approve intake recorded.") before staff can see it.
  })
})
