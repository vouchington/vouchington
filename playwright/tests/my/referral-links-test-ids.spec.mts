import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestAmexReferralProgram } from '../../helpers/insert-test-referral-program.mts'
import { randomSuffix } from '@vouchington/playwright'
import { createTestReferralProgramLink } from '../../../backend/test-helpers/entities/landing-pages.mts'

test.describe('My Referral Links test ids', () => {
  test('link action controls', async ({ page }) => {
    const user = await withCleanUser(page)
    const program = await insertTestAmexReferralProgram()
    await createTestReferralProgramLink({
      userId: user.id,
      referralProgramId: program.topicId,
      url: `https://americanexpress.com/en-us/referral/pw-${randomSuffix()}`,
      label: 'Playwright Amex link',
    })
    await navigateTo(page, '/my/referral-links')

    await expect(page.getByTestId('referral-link-actions-edit-label')).toBeVisible()
    await expect(page.getByTestId('referral-link-actions-deactivate')).toBeVisible()
    await expect(page.getByTestId('referral-link-actions-unfurl')).toBeVisible()

    await page.getByTestId('referral-link-actions-delete').click()
    await expect(page.getByTestId('referral-link-actions-confirm')).toBeVisible()
    await expect(page.getByTestId('referral-link-actions-cancel')).toBeVisible()
    await page.getByTestId('referral-link-actions-cancel').click()

    await page.getByTestId('referral-link-actions-edit-label').click()
    await expect(page.getByTestId('referral-link-groups-save')).toBeVisible()
    await expect(page.getByTestId('referral-link-groups-cancel')).toBeVisible()
  })

  test('a slow label save keeps the label typed for the next link', async ({ page }) => {
    const user = await withCleanUser(page)
    const program = await insertTestAmexReferralProgram()
    const createLink = (label: string) =>
      createTestReferralProgramLink({
        userId: user.id,
        referralProgramId: program.topicId,
        url: `https://americanexpress.com/en-us/referral/pw-${randomSuffix()}`,
        label,
      })
    const firstId = await createLink('First link')
    const nextId = await createLink('Next link')
    await navigateTo(page, '/my/referral-links')

    const first = page.locator(`[data-focus-row="${firstId}"]`)
    const next = page.locator(`[data-focus-row="${nextId}"]`)
    const nextLabel = next.getByRole('textbox', { name: 'Label' })
    const endpoint = `**/api/v1/referral-links/${firstId}`
    const release = Promise.withResolvers<void>()
    await page.route(
      endpoint,
      async route => {
        await release.promise
        await route.continue()
      },
      { times: 1 },
    )
    const saving = page.waitForRequest(endpoint)
    try {
      await first.getByTestId('referral-link-actions-edit-label').click()
      await first.getByRole('textbox', { name: 'Label' }).fill('First renamed')
      await first.getByTestId('referral-link-groups-save').click()
      await saving
      await next.getByTestId('referral-link-actions-edit-label').click()
      await nextLabel.fill('Next renamed')
    } finally {
      release.resolve()
    }
    await expect(first.getByText('First renamed', { exact: true })).toBeVisible()
    await expect(nextLabel).toHaveValue('Next renamed')

    await next.getByTestId('referral-link-groups-save').click()
    await expect(next.getByText('Next renamed', { exact: true })).toBeVisible()
    await reloadPage(page)
    await expect(first.getByText('First renamed', { exact: true })).toBeVisible()
    await expect(next.getByText('Next renamed', { exact: true })).toBeVisible()
  })
})
