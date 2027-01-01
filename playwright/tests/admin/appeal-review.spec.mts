import { test, expect, type Page } from '../../helpers/test.mts'
import { loginAsUser, createSiteModeratorUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  insertTestUserWarning,
  insertTestModerationAppeal,
} from '../../../backend/test-helpers/index.mts'

const original = 'We are keeping the original decision.'

async function makeAppeal() {
  const user = await createTestUser()
  const issuer = await createTestUser()
  const warning = await insertTestUserWarning({
    userId: user.id,
    issuedById: issuer.id,
    reason: 'A rule was cited.',
  })
  return insertTestModerationAppeal({
    appellantId: user.id,
    userWarningId: warning.id,
    communityId: warning.community_id,
    appealReason: `Review appeal ${randomSuffix()}`,
    publicResponse: original,
  })
}

function openButton(page: Page, id: string) {
  return page.locator(`[data-appeal-id="${id}"]`).getByTestId('appeal-open')
}

async function visitAppeals(page: Page) {
  const moderator = await createSiteModeratorUser()
  await loginAsUser(page, moderator.id)
  await navigateTo(page, '/appeals')
}

async function openAppeal(page: Page, id: string) {
  await visitAppeals(page)
  await openButton(page, id).click()
  const response = page.getByTestId('appeal-public-response')
  await expect(response).toHaveValue(original)
  return response
}

async function openSecondBeforeFirst(page: Page, act: () => Promise<void>) {
  const [first, second] = await Promise.all([makeAppeal(), makeAppeal()])
  await visitAppeals(page)
  const release = Promise.withResolvers<void>()
  const path = `**/api/v1/appeals/${first.id}`
  await page.route(path, async route => {
    await release.promise
    await route.continue()
  })
  const button = openButton(page, first.id)
  const detail = page.getByTestId('appeal-detail')
  const started = page.waitForRequest(path)
  try {
    await button.click()
    await started
    await openButton(page, second.id).click()
    await expect(detail).toContainText(second.appeal_reason)
    await act()
  } finally {
    release.resolve()
  }
  // The first row is enabled only once the detail read has been handled.
  await expect(button).toBeEnabled()
  return second.appeal_reason
}

test('a late appeal read keeps the second case and its draft open', async ({ page }) => {
  const field = page.getByTestId('appeal-public-response')
  const reason = await openSecondBeforeFirst(page, () => field.fill('Current second response'))
  await expect(page.getByTestId('appeal-detail')).toContainText(reason)
  await expect(field).toHaveValue('Current second response')
})

test('a late appeal read leaves the second dialog closed', async ({ page }) => {
  const detail = page.getByTestId('appeal-detail')
  await openSecondBeforeFirst(page, async () => {
    await page.keyboard.press('Escape')
    await expect(detail).toBeHidden()
  })
  await expect(detail).toBeHidden()
})

test('a blank response stays editable until substantive wording is approved', async ({ page }) => {
  const appeal = await makeAppeal()
  const field = await openAppeal(page, appeal.id)
  const approve = page.getByTestId('appeal-approve')
  const send = page.getByTestId('appeal-send')
  for (const blank of ['   ', '\t', '\n\n']) {
    await field.fill(blank)
    await expect(approve).toBeDisabled()
    await expect(send).toBeDisabled()
    await expect(field).toBeEditable()
  }
  const content = 'We reviewed your appeal.\n\nWe reversed the original decision.'
  await field.fill(content)
  await approve.click()
  await expect(send).toBeEnabled()
  await expect(field).toHaveValue(content)
})

test.describe('concurrent approval', () => {
  test.use({ allowErrorToasts: 'An outdated moderator receives a conflict.' })

  test('a moderator must review a changed response before approving it', async ({
    page,
    withMonitoredPage,
  }) => {
    const appeal = await makeAppeal()
    const field = await openAppeal(page, appeal.id)
    // Undoing an edit must not save the old text over a newer decision.
    await field.fill('Temporary wording')
    await field.fill(original)
    await withMonitoredPage(async other => {
      const changed = await openAppeal(other, appeal.id)
      const path = `**/api/v1/appeals/${appeal.id}/approval`
      const release = Promise.withResolvers<void>()
      await other.route(path, async route => {
        await release.promise
        await route.continue()
      })
      const updated = 'We are reversing the original decision.'
      await changed.fill(updated)
      const pending = other.waitForRequest(path)
      try {
        await other.getByTestId('appeal-approve').click()
        await pending
        await expect(field).toHaveValue(original)
        const approval = page.waitForResponse(path)
        await page.getByTestId('appeal-approve').click()
        expect((await approval).status()).toBe(409)
        await expect(field).toHaveValue(updated)
        await expect(page.getByTestId('appeal-send')).toBeDisabled()
      } finally {
        release.resolve()
      }
      await expect(other.getByTestId('appeal-send')).toBeEnabled()
      await expect(changed).toHaveValue(updated)
    })
  })
})

test.describe('retrying the conflict refresh', () => {
  test.use({
    allowErrorToasts: 'The first read after the approval conflict fails.',
    expectedServerErrors: [
      { pattern: /\/appeals\/[^?]+\?consistency=primary$/, reason: 'Fail the first refresh.' },
    ],
  })

  async function retryConflict(page: Page, moveToClose: boolean) {
    const appeal = await makeAppeal()
    const field = await openAppeal(page, appeal.id)
    const path = `**/api/v1/appeals/${appeal.id}`
    const refresh = `${path}?consistency=primary`
    const approval = page.getByTestId('appeal-approve')
    await page.route(
      `${path}/approval`,
      route => route.fulfill({ status: 409, json: { message: 'Changed' } }),
      { times: 1 },
    )
    await page.route(
      refresh,
      route => route.fulfill({ status: 500, json: { message: 'Unavailable' } }),
      { times: 1 },
    )
    await approval.click()
    const retry = page.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeEnabled()
    const close = page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true })
    const release = Promise.withResolvers<void>()
    await page.route(refresh, async route => {
      await release.promise
      await route.continue()
    })
    const started = page.waitForRequest(refresh)
    try {
      await retry.press('Enter')
      await started
      await expect(retry).toBeDisabled()
      if (moveToClose) await close.focus()
    } finally {
      release.resolve()
    }
    await expect(field).toHaveValue(original)
    await expect(approval).toBeEnabled()
    await expect(page.getByTestId('appeal-send')).toBeDisabled()
    return close
  }

  test('keyboard retry restores focus to the review', async ({ page }) => {
    await retryConflict(page, false)
    await expect(page.getByTestId('appeal-detail')).toBeFocused()
  })

  test('retry leaves focus on Close', async ({ page }) => {
    const close = await retryConflict(page, true)
    await expect(close).toBeFocused()
  })
})
