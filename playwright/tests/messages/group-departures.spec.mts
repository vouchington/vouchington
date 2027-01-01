import {
  createTestGroupConversation,
  createTestUser,
  softDeleteUser,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { test, expect, type Page } from '../../helpers/test.mts'

async function group() {
  const owner = await createTestUser()
  const member = await createTestUser()
  const conversation = await createTestGroupConversation({
    createdById: owner.id,
    memberUserIds: [member.id],
  })
  return { owner, member, path: `/messages/${conversation.id}` }
}

test('leaving asks before discarding and removes the sidebar link', async ({ page }) => {
  const { member, path } = await group()
  await loginAsUser(page, member.id)
  await navigateTo(page, path)
  const input = page.getByTestId('dm-compose-input')
  const link = page.getByTestId('messages-conversation-link')
  const leave = page.getByTestId('leave-conversation-button')
  const dialog = page.getByRole('alertdialog')
  await expect(link).toBeVisible()
  await input.fill('Meet at 5?')
  let removals = 0
  page.on('request', request => {
    if (request.method() === 'DELETE' && request.url().includes('/participants/')) removals++
  })
  await leave.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(input).toHaveValue('Meet at 5?')
  expect(removals).toBe(0)
  await leave.click()
  await dialog.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(page).toHaveURL('/messages')
  await expect(link).toHaveCount(0)
  expect(removals).toBe(1)
})

test('a delayed sidebar page cannot restore a group after leaving', async ({ page }) => {
  const { member, path } = await group()
  const other = await createTestUser()
  const remaining = await createTestGroupConversation({
    createdById: other.id,
    memberUserIds: [member.id],
  })
  await loginAsUser(page, member.id)
  const captured = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route(
    '**/api/v1/my/messages?*',
    async route => {
      const response = await route.fetch()
      captured.resolve()
      await release.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  try {
    await navigateTo(page, path)
    await captured.promise
    await page.getByTestId('leave-conversation-button').click()
    await expect(page).toHaveURL('/messages')
  } finally {
    release.resolve()
  }
  await expect(page.getByTestId('messages-conversation-link')).toHaveAttribute(
    'href',
    `/messages/${remaining.id}`,
  )
})

test('a pending send prevents leaving until the message arrives', async ({ page }) => {
  const { member, path } = await group()
  await loginAsUser(page, member.id)
  await navigateTo(page, path)
  await page.getByTestId('dm-compose-input').fill('Meet at 5?')
  const gate = Promise.withResolvers<void>()
  const url = `**/api/v1/my${path}/messages`
  await page.route(
    url,
    async route => {
      await gate.promise
      await route.continue()
    },
    { times: 1 },
  )
  const pending = page.waitForRequest(url)
  const done = page.waitForResponse(url)
  const leave = page.getByTestId('leave-conversation-button')
  try {
    await page.getByTestId('dm-send-button').click()
    await pending
    await expect(leave).toBeDisabled()
  } finally {
    gate.resolve()
  }
  expect((await done).status()).toBe(201)
  await expect(leave).toBeEnabled()
})

async function checkLastRecipientDeparture(
  page: Page,
  depart: (memberId: string, path: string) => Promise<void>,
) {
  const { owner, member, path } = await group()
  await loginAsUser(page, owner.id)
  await navigateTo(page, path)
  const input = page.getByTestId('dm-compose-input')
  const send = page.getByTestId('dm-send-button')
  await input.fill('Still coming?')
  await expect(send).toBeEnabled()
  await depart(member.id, path)
  const response = page.waitForResponse(
    r => r.request().method() === 'POST' && r.url().endsWith(`${path}/messages`),
  )
  await send.click()
  expect((await response).status()).toBe(403)
  await expect(
    page.getByText('Nobody else is in this conversation. Add a participant to send a message.'),
  ).toBeVisible()
  await expect(input).toHaveValue('Still coming?')
  await expect(send).toBeDisabled()
  await expect(page.getByTestId('participant-item')).toHaveCount(1)
  await input.clear()
  await reloadPage(page)
  await expect(page.getByTestId('participant-item')).toHaveCount(1)
  await input.fill('Still coming?')
  await expect(send).toBeDisabled()
}

test('an owner keeps the draft but cannot send to an empty group', async ({
  page,
  withMonitoredPage,
}) => {
  await checkLastRecipientDeparture(page, async (memberId, path) => {
    await withMonitoredPage(async other => {
      await loginAsUser(other, memberId)
      await navigateTo(other, path)
      await other.getByTestId('leave-conversation-button').click()
      await expect(other).toHaveURL('/messages')
    })
  })
})

test('deleting the last recipient keeps the draft and disables Send', async ({ page }) => {
  await checkLastRecipientDeparture(page, softDeleteUser)
  await expect(page.getByTestId('messages-conversation-link')).toHaveText('Direct Message')
})

test('a complete inbox refresh removes a conversation after losing membership', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, member, path } = await group()
  await loginAsUser(page, member.id)
  await navigateTo(page, '/messages')
  const rows = page.getByTestId('messages-inbox-item')
  await expect(rows).toHaveCount(1)
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    expect(
      (await apiRequest(other, 'DELETE', `/api/v1/my${path}/participants/${member.id}`)).status(),
    ).toBe(204)
  })
  const refreshed = page.waitForResponse(
    r => r.url().includes('/api/v1/my/messages') && r.request().method() === 'GET',
  )
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  expect((await refreshed).ok()).toBeTruthy()
  await expect(rows).toHaveCount(0)
})
