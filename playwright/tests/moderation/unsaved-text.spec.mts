import { createTestUser, insertTestModerationReport } from '../../../backend/test-helpers/index.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Page } from '../../helpers/test.mts'
import { TEST_USER_ID } from '../../../integration-tests/web/helpers/constants.mts'

test.use({ storageState: ADMIN_AUTH_STATE })

async function checkDismissal(page: Page, triggerId: string, fieldId: string) {
  const trigger = page.getByTestId(triggerId).first()
  await trigger.focus()
  await trigger.press('Enter')
  const field = page.getByTestId(fieldId)
  await field.fill('Unfinished')
  const question = page.getByRole('alertdialog', { name: 'Discard your changes?' })
  await field.press('Escape')
  await expect(question).toHaveAccessibleDescription('You’ll lose your unsaved changes.')
  await expect(question.getByRole('button', { name: 'Keep editing' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(field).toBeFocused()
  await expect(question).toBeHidden()
  // Radix DismissableLayer re-attaches its document pointerdown listener in a
  // setTimeout(..., 0) inside a passive effect after the parent layer re-enables
  // pointer events. Wait for pointer-events to restore, the effect to flush, and
  // a zero-delay macrotask to drain behind it before clicking outside.
  await expect(field).toHaveCSS('pointer-events', 'auto')
  await page.evaluate(
    () =>
      new Promise<void>(resolve => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            // no-mistakes-disable-next-line forbidden-calls: zero-delay timer turn (not a fixed sleep) to drain FIFO behind Radix DismissableLayer's setTimeout(..., 0) pointerdown listener attachment.
            setTimeout(resolve, 0)
          }),
        )
      }),
  )
  await page.mouse.click(3, 3)
  await expect(question).toBeVisible()
  await expect(field).toHaveValue('Unfinished')
  await question.getByRole('button', { name: 'Keep editing' }).click()
  await expect(field).toBeFocused()
  await field.press('Escape')
  await question.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(field).toBeHidden()
  return trigger
}

test('protects warning text', async ({ page }) => {
  const target = requireTestValue(await createTestUser(), 'Missing target')
  await navigateTo(page, `/user/${target.id}/admin`)
  const trigger = await checkDismissal(page, 'issue-warning-trigger', 'issue-warning-reason')
  await expect(trigger).toBeFocused()
})

test('protects moderator notes', async ({ page }) => {
  const username = `notes-${randomSuffix()}`
  const target = requireTestValue(await createTestUser({ username }), 'Missing target')
  await insertTestModerationReport({
    reporterUserId: TEST_USER_ID,
    entityType: 'user',
    entityId: target.id,
    reason: 'spam',
  })
  await navigateTo(page, '/reports')
  const row = page.getByTestId('report-cluster-row').filter({ hasText: username })
  await row.getByRole('button', { name: new RegExp(username) }).click()
  const trigger = await checkDismissal(page, 'user-mod-notes-trigger', 'mod-note-body')
  await expect(trigger).toBeFocused()
})
