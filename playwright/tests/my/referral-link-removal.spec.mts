import { randomSuffix } from '@vouchington/playwright'
import { createTestReferralProgramLink } from '../../../backend/test-helpers/entities/landing-pages.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { insertTestAmexReferralProgram } from '../../helpers/insert-test-referral-program.mts'
import { test, expect, type Page } from '../../helpers/test.mts'

async function openLinks(page: Page) {
  const user = await withCleanUser(page)
  const program = await insertTestAmexReferralProgram()
  const add = (label: string) =>
    createTestReferralProgramLink({
      userId: user.id,
      referralProgramId: program.topicId,
      url: `https://americanexpress.com/en-us/referral/pw-${randomSuffix()}`,
      label,
    })
  const firstId = await add('First referral')
  const secondId = await add('Other referral')
  await navigateTo(page, '/my/referral-links')
  const first = page.locator(`[data-focus-row="${firstId}"]`)
  const second = page.locator(`[data-focus-row="${secondId}"]`)
  return { first, second, endpoint: `**/api/v1/referral-links/${firstId}` }
}

test('a pending link removal stays busy while a different prompt opens and closes', async ({
  page,
}) => {
  const { first, second, endpoint } = await openLinks(page)
  const confirm = first.getByTestId('referral-link-actions-confirm')
  const cancel = first.getByTestId('referral-link-actions-cancel')
  const release = Promise.withResolvers<void>()
  await page.route(
    endpoint,
    async route => {
      await release.promise
      await route.continue()
    },
    { times: 1 },
  )
  try {
    await first.getByTestId('referral-link-actions-delete').press('Enter')
    await expect(confirm).toBeFocused()
    const deleting = page.waitForRequest(endpoint)
    await page.keyboard.press('Enter')
    expect((await deleting).method()).toBe('DELETE')
    await expect(confirm).toHaveAttribute('aria-busy', 'true')
    await expect(confirm).toBeDisabled()
    await expect(cancel).toBeDisabled()
    await second.getByTestId('referral-link-actions-delete').press('Enter')
    await expect(second.getByTestId('referral-link-actions-confirm')).toBeFocused()
    await second.getByTestId('referral-link-actions-cancel').press('Enter')
    await expect(second.getByTestId('referral-link-actions-edit-label')).toBeFocused()
    await expect(confirm).toBeDisabled()
    await expect(cancel).toBeDisabled()
  } finally {
    release.resolve()
  }
  await expect(first).toHaveCount(0)
  await expect(second.getByTestId('referral-link-actions-edit-label')).toBeFocused()
  await reloadPage(page)
  await expect(second).toBeVisible()
  await expect(first).toHaveCount(0)
})

test('deleting from the older prompt leaves focus on the other link’s Cancel button', async ({
  page,
}) => {
  const { first, second } = await openLinks(page)
  for (const row of [first, second]) {
    await row.getByTestId('referral-link-actions-delete').press('Enter')
    await expect(row.getByTestId('referral-link-actions-confirm')).toBeFocused()
  }
  await first.getByTestId('referral-link-actions-confirm').press('Enter')
  await expect(first).toHaveCount(0)
  await expect(second.getByTestId('referral-link-actions-cancel')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(second.getByTestId('referral-link-actions-edit-label')).toBeFocused()
  await reloadPage(page)
  await expect(second).toBeVisible()
})
