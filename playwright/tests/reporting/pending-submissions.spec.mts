import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestPost,
  insertTestUserWarning,
} from '../../../backend/test-helpers/index.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'

test.use({
  allowErrorToasts: 'The first submission fails so the member can retry the same draft.',
  expectedServerErrors: [
    { pattern: /api\/v1\/(appeals|reports)$/, reason: 'Held first submission returns 500.' },
  ],
})

async function rejectFirstSubmission(page: Page, path: string) {
  const release = Promise.withResolvers<void>()
  await page.route(
    path,
    async route => {
      await release.promise
      await route.fulfill({ status: 500, json: { error: 'Server error' } })
    },
    { times: 1 },
  )
  return release.resolve
}

test('Escape during a report keeps the reason and note for retry', async ({ page }) => {
  const owner = await createTestUser()
  await withCleanUser(page)
  const id = await insertTestPost({
    title: 'Discussion',
    slug: `report-${randomSuffix()}`,
    createdById: owner.id,
    markdown: 'Report this post.',
    postType: 'discussion',
  })
  await navigateTo(page, `/discussion/${id}`)
  await page.getByTestId('post-detail-overflow-trigger').click()
  await page.getByTestId('report-menu-item').click()
  const dialog = page.getByTestId('report-dialog')
  const note = dialog.getByRole('textbox')
  const reason = dialog.getByTestId('report-reason-spam')
  await reason.click()
  const text = 'The original text is repeated across posts.'
  await note.pressSequentially(text)
  const release = await rejectFirstSubmission(page, '**/api/v1/reports')
  const submit = dialog.getByTestId('report-submit')
  try {
    await submit.click()
    await expect(note).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible()
  } finally {
    release()
  }
  await expect(note).toBeEnabled()
  await expect(note).toHaveValue(text)
  await expect(reason).toBeChecked()
  await submit.click()
  await expect(dialog.getByTestId('report-success-message')).toBeVisible()
})

test('Escape during an appeal keeps the reason and statement for retry', async ({ page }) => {
  const user = await withCleanUser(page)
  const admin = await createTestUser({ administrator: true })
  await insertTestUserWarning({
    userId: user.id,
    issuedById: admin.id,
    reason: 'Example warning',
    publicMessage: 'This is a warning.',
  })
  await navigateTo(page, '/my/warnings')
  await page.getByTestId('appeal-dialog-trigger').click()
  const reason = page.getByRole('combobox')
  await reason.click()
  await page.getByTestId('appeal-reason-option-incorrect_facts').click()
  const statement = page.getByTestId('appeal-form').getByRole('textbox')
  const text = 'The cited post was taken out of context.'
  await statement.click()
  await statement.pressSequentially(text)
  const release = await rejectFirstSubmission(page, '**/api/v1/appeals')
  const submit = page.getByTestId('appeal-submit-button')
  try {
    await expect(submit).toBeEnabled()
    await statement.press('ControlOrMeta+Enter')
    await expect(statement).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(statement).toBeVisible()
  } finally {
    release()
  }
  await expect(statement).toBeEnabled()
  await expect(statement).toHaveValue(text)
  await expect(reason).toContainText('The facts cited are incorrect')
  await expect(submit).toBeEnabled()
  await statement.press('ControlOrMeta+Enter')
  await expect(page.getByTestId('appeal-form')).toBeHidden()
})
