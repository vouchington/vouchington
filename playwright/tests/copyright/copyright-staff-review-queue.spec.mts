import AxeBuilder from '@axe-core/playwright'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { loginAsMfaUser } from '../../helpers/auth.mts'
import { createPendingCopyrightFormIntakeFixture } from '../../helpers/create-copyright-case-fixture.mts'
import { revealOwnedQueueItem } from '../../helpers/copyright-queue.mts'
import { listCopyrightStaffQueue } from '../../../backend/services/copyright-notices/read-models-staff.mts'
import { approveEuIntake } from '../../helpers/copyright-eu-intake.mts'
import { seedPendingTerritorialNotice } from '../../../backend/test-helpers/services/copyright-notices/territorial-routes.mts'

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
    await approveButton.click()
    const reviewResponse = await reviewResponsePromise
    expect(reviewResponse.ok()).toBe(true)

    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Approve intake recorded.' }),
    ).toBeVisible()
    await expect(item).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const remaining = await listCopyrightStaffQueue(fixture.moderator, {
      limit: 1,
      noticeIds: [fixture.noticeId],
    })
    expect(remaining.cases).toHaveLength(0)
  })

  test('recording a decision preserves the drafts on a different notice', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    const { claimant, staff } = await approveEuIntake(cleanup)
    const firstId = await seedPendingTerritorialNotice('eu_dsa', claimant)
    const secondId = await seedPendingTerritorialNotice('eu_dsa', claimant)
    await loginAsMfaUser(page, staff.id)
    await navigateTo(page, '/copyright/review-queue')
    const first = page.locator(`[data-notice-id="${firstId}"]`)
    const second = page.locator(`[data-notice-id="${secondId}"]`)
    await revealOwnedQueueItem(page, first, QUEUE_ENDPOINT)
    await revealOwnedQueueItem(page, second, QUEUE_ENDPOINT)
    const rationale = second.getByLabel('Internal rationale')
    const explanation = second.getByLabel('Why we decided this')
    await rationale.fill('Check the second image credit')
    await explanation.fill('The second photograph has a separate license.')
    await first.getByLabel('Internal rationale').fill('Reviewed the original photograph')
    await first.getByLabel('Why we decided this').fill('The original photograph is absent.')
    const submit = first.getByTestId('copyright-staff-territorial-decision-submit')
    await submit.click()
    await expect(page.getByText('Territorial decision recorded.', { exact: true })).toBeVisible()
    await expect(submit).not.toBeAttached()
    await expect(rationale).toHaveValue('Check the second image credit')
    await expect(explanation).toHaveValue('The second photograph has a separate license.')
  })

  test('keeps landmarks unique and every scroll area reachable with several cases', async ({
    page,
  }) => {
    await using cleanup = new AsyncDisposableStack()
    const { claimant, staff } = await approveEuIntake(cleanup)
    const noticeIds = [
      await seedPendingTerritorialNotice('eu_dsa', claimant),
      await seedPendingTerritorialNotice('eu_dsa', claimant),
    ]
    await loginAsMfaUser(page, staff.id)
    await navigateTo(page, '/copyright/review-queue')
    for (const noticeId of noticeIds) {
      const item = page
        .getByTestId('copyright-staff-case')
        .and(page.locator(`[data-notice-id="${noticeId}"]`))
      await revealOwnedQueueItem(page, item, QUEUE_ENDPOINT)
      await expect(item.getByTestId('copyright-staff-territorial')).toBeVisible()
    }
    const { violations } = await new AxeBuilder({ page })
      .withRules(['landmark-unique', 'scrollable-region-focusable'])
      .analyze()
    expect(violations).toStrictEqual([])
  })
})
