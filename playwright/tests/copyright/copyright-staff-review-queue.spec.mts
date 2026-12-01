import { expect, test } from '../../helpers/test.mts'
import { loginAsMfaUser } from '../../helpers/auth.mts'
import { createPendingCopyrightFormIntakeFixture } from '../../helpers/create-copyright-case-fixture.mts'
import { revealOwnedQueueItem } from '../../helpers/copyright-queue.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

const QUEUE_ENDPOINT = '/api/v1/copyright-notices/review-queue'

test.describe('Copyright staff review queue', () => {
  test('Approve intake requires a rationale, shows feedback, and removes the case', async ({
    page,
  }) => {
    const fixture = await createPendingCopyrightFormIntakeFixture()
    await loginAsMfaUser(page, fixture.moderator.id)
    await navigateTo(page, '/copyright/review-queue')

    const item = page
      .getByTestId('copyright-staff-case')
      .and(page.locator(`[data-notice-id="${fixture.noticeId}"]`))
    await revealOwnedQueueItem(page, item, QUEUE_ENDPOINT)

    const rationaleInput = page.getByTestId('copyright-staff-review-rationale')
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
    await approveButton.click()
    const reviewResponse = await reviewResponsePromise
    expect(reviewResponse.ok()).toBe(true)

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(item).toHaveCount(0)
    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Approve intake recorded.',
    )
  })
})
