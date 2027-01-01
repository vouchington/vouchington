import { apiRequest } from '../../helpers/api-request.mts'
import { randomSuffix } from '@vouchington/playwright'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import {
  deleteOwnedHouseholdsForTestUser,
  countOwnedHouseholdsForTestUser,
} from '../../../backend/test-helpers/entities/households.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { loginAsUser, withCleanUser } from '../../helpers/auth.mts'
import { loseNextReply } from '../../helpers/lose-next-reply.mts'
import { expect, test, type Page, type Locator } from '../../helpers/test.mts'

test.use({
  allowErrorToasts: 'The first create succeeds but the browser receives a gateway timeout',
  expectedServerErrors: [
    {
      pattern: /\/api\/v1\/(households|lists|my\/messages)$/,
      reason: 'Simulated loss of a successful creation response',
    },
  ],
})

async function loseCreation(page: Page, button: Locator, path: string) {
  await loseNextReply(page, 'POST', `**${path}`)
  const failed = page.waitForResponse(r => r.status() === 504 && new URL(r.url()).pathname === path)
  await button.click()
  await failed
  await expect(button).toBeEnabled()
}

test('retrying Create list keeps a single list', async ({ page }) => {
  await withCleanUser(page)
  await navigateTo(page, '/my/lists')
  await expect(page.getByTestId('my-lists-empty')).toBeVisible()
  await page.getByTestId('create-list-button').click()
  const name = page.getByTestId('list-form-name')
  await name.fill('Hiking')
  await loseCreation(page, page.getByTestId('list-form-submit'), '/api/v1/lists')
  await expect(name).toHaveValue('Hiking')
  await name.press('Enter')
  await expect(page.getByTestId('list-name')).toHaveText('Hiking')
  await page.goBack()
  await reloadPage(page)
  await expect(page.getByTestId('my-list-item')).toHaveText(['Hiking'])
})

test('retrying Create household uses just one ownership slot', async ({ page }) => {
  const user = await withCleanUser(page)
  await deleteOwnedHouseholdsForTestUser(user.id)
  await navigateTo(page, '/my/household')
  const button = page.getByTestId('household-create')
  await loseCreation(page, button, '/api/v1/households')
  expect(await countOwnedHouseholdsForTestUser(user.id)).toBe(1)
  await button.click()
  await expect(page.getByTestId('household-members-heading')).toHaveText('Your household')
  expect(await countOwnedHouseholdsForTestUser(user.id)).toBe(1)
})

test('retrying a first message leaves one group with the message in both inboxes', async ({
  page,
  withMonitoredPage,
}) => {
  await withCleanUser(page)
  const [first, second] = await Promise.all([
    createTestUser({ username: `alfa-${randomSuffix()}` }),
    createTestUser({ username: `beta-${randomSuffix()}` }),
  ])
  await navigateTo(page, '/messages/new')
  for (const user of [first, second]) {
    await page.getByTestId('recipient-picker-input').pressSequentially(user.username!)
    await page.getByTestId('recipient-picker-item').filter({ hasText: user.username! }).click()
  }
  const body = page.getByTestId('new-message-body-input')
  await body.fill('Dinner at eight')
  const button = page.getByTestId('new-message-submit-button')
  await loseCreation(page, button, '/api/v1/my/messages')
  await expect(body).toHaveValue('Dinner at eight')
  await button.click()
  await expect(page.getByTestId('dm-thread-messages')).toContainText('Dinner at eight')
  const path = new URL(page.url()).pathname
  const inbox = await apiRequest(page, 'GET', '/api/v1/my/messages')
  expect(inbox.ok()).toBe(true)
  expect((await inbox.json()).results).toStrictEqual([
    expect.objectContaining({ id: path.split('/').at(-1) }),
  ])
  await withMonitoredPage(async member => {
    await loginAsUser(member, first.id)
    await navigateTo(member, '/messages')
    const rows = member.getByTestId('messages-inbox-item')
    await expect(rows).toHaveCount(1)
    await expect(rows).toHaveAttribute('href', path)
    await rows.click()
    await expect(member.getByTestId('dm-thread-messages')).toContainText('Dinner at eight')
  })
})
