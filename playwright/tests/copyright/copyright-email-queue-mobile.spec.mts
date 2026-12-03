import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { assertNoHorizontalScroll } from 'vouchington-tooling/playwright'
import { loginAsMfaUser } from '../../helpers/auth.mts'
import { revealOwnedQueueItem } from '../../helpers/copyright-queue.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { createParsedCopyrightEmailIntake } from '../../../backend/test-helpers/copyright-email-intake-fixtures.mts'

const QUEUE_ENDPOINT = '/api/v1/copyright-email-intakes/review-queue'
const MOBILE_VIEWPORT = { width: 390, height: 844 }

test('email review queue rows wrap without horizontal overflow at 390px', async ({ page }) => {
  const intake = await createParsedCopyrightEmailIntake()
  const staff = await createTestUser({ administrator: true })
  await page.setViewportSize(MOBILE_VIEWPORT)
  await loginAsMfaUser(page, staff.id)
  await navigateTo(page, '/copyright/email-review')
  const item = page
    .getByTestId('copyright-email-queue-item-select')
    .and(page.locator(`[data-intake-id="${intake.id}"]`))
  await revealOwnedQueueItem(page, item, QUEUE_ENDPOINT)

  const box = await item.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.x + box!.width).toBeLessThanOrEqual(MOBILE_VIEWPORT.width)
  await assertNoHorizontalScroll(page)
})
