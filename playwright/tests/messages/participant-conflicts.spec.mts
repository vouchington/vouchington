import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, type WithMonitoredPage } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { apiRequest } from '../../helpers/api-request.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  createTestGroupConversation,
} from '../../../backend/test-helpers/index.mts'
import {
  conversationParticipantLimitsConfig,
  getConversationParticipantLimit,
} from '../../../backend/services/messaging/participant-limits.mts'

test.use({ locale: 'es', allowErrorToasts: 'Verify localized stale recipient errors' })

async function seed() {
  const suffix = randomSuffix()
  const username = `invitee-${suffix}`
  const [owner, member, other, invitee] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser(),
    createTestUser({ username }),
  ])
  const group = await createTestGroupConversation({
    createdById: owner.id,
    memberUserIds: [member.id, other.id],
  })
  return {
    owner,
    member,
    invitee,
    username,
    path: `/messages/${group.id}`,
    url: `/api/v1/my/messages/${group.id}`,
  }
}

async function search(page: Page, username: string) {
  await page.getByTestId('add-participant-button').click()
  await page.getByTestId('add-participant-input').pressSequentially(username)
  const match = page.getByTestId('add-participant-item').filter({ hasText: username })
  await expect(match).toBeVisible()
  return match
}

test('a member reviews a changed audience before confirming their draft', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, member, username, path, url } = await seed()
  await loginAsUser(page, member.id)
  await navigateTo(page, path)
  const input = page.getByTestId('dm-compose-input')
  const draft = 'Dinner changed to six'
  await input.fill(draft)
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    await navigateTo(other, path)
    const match = await search(other, username)
    await match.click()
    await expect(other.getByTestId('participant-item')).toHaveCount(4)
  })
  const send = page.getByTestId('dm-send-button')
  const response = page.waitForResponse(
    r => r.request().method() === 'POST' && r.url().endsWith(`${url}/messages`),
  )
  await send.click()
  expect((await response).status()).toBe(412)
  await expect(
    page.getByText(
      'Los destinatarios han cambiado. Revisa la lista antes de volver a enviar el mensaje.',
    ),
  ).toBeVisible()
  await expect(page.getByTestId('group-thread-header')).toContainText(username)
  await expect(page.getByTestId('participant-item')).toHaveCount(4)
  await expect(page.getByTestId('messages-conversation-link')).toContainText(username)
  await expect(input).toHaveValue(draft)
  const messages = page.getByTestId('dm-thread-messages').getByText(draft, { exact: true })
  await expect(messages).toHaveCount(0)
  const confirmation = page.waitForResponse(
    r => r.request().method() === 'POST' && r.url().endsWith(`${url}/messages`),
  )
  await send.click()
  expect((await confirmation).status()).toBe(201)
  await expect(input).toHaveValue('')
  await expect(messages).toHaveCount(1)
})

async function conflict(
  page: Page,
  withMonitoredPage: WithMonitoredPage,
  scenario: 'policy' | 'duplicate',
) {
  const { owner, member, invitee, username, path, url } = await seed()
  await loginAsUser(page, member.id)
  await withMonitoredPage(async other => {
    await loginAsUser(other, owner.id)
    expect(
      (await apiRequest(other, 'PATCH', url, { participant_add_policy: 'all_members' })).status(),
    ).toBe(200)
    await navigateTo(page, path)
    const match = await search(page, username)
    const mutation =
      scenario === 'policy'
        ? await apiRequest(other, 'PATCH', url, { participant_add_policy: 'owner_only' })
        : await apiRequest(other, 'POST', `${url}/participants`, { user_id: invitee.id })
    expect(mutation.ok()).toBe(true)
    await match.click()
  })
  await expect(page.getByText('Error al agregar participante')).toBeVisible()
  return username
}

test('hides the add button after the owner restricts additions', async ({
  page,
  withMonitoredPage,
}) => {
  await conflict(page, withMonitoredPage, 'policy')
  await expect(page.getByTestId('add-participant-button')).toBeHidden()
})

test('shows the updated roster after a duplicate addition', async ({ page, withMonitoredPage }) => {
  const username = await conflict(page, withMonitoredPage, 'duplicate')
  await expect(page.getByTestId('group-thread-header')).toContainText(username)
  await expect(page.getByTestId('participant-item')).toHaveCount(4)
})

test('shows who filled the group when another member takes the last slot', async ({
  page,
  withMonitoredPage,
}) => {
  const { owner, member, username, path, url } = await seed()
  const lastUsername = `last-${randomSuffix()}`
  const last = await createTestUser({ username: lastUsername })
  await conversationParticipantLimitsConfig.waitForInitialization()
  const previousLimit = getConversationParticipantLimit()
  try {
    await conversationParticipantLimitsConfig.setFields({ participants_per_conversation: 4 })
    await loginAsUser(page, member.id)
    await withMonitoredPage(async other => {
      await loginAsUser(other, owner.id)
      expect(
        (await apiRequest(other, 'PATCH', url, { participant_add_policy: 'all_members' })).status(),
      ).toBe(200)
      await navigateTo(page, path)
      const match = await search(page, username)
      expect(
        (await apiRequest(other, 'POST', `${url}/participants`, { user_id: last.id })).ok(),
      ).toBe(true)
      await match.click()
      await expect(
        page.getByText('Este grupo ha alcanzado el límite de participantes.'),
      ).toBeVisible()
      const header = page.getByTestId('group-thread-header')
      const participants = page.getByTestId('participant-item')
      await expect(header).toContainText(lastUsername)
      await expect(participants.filter({ hasText: lastUsername })).toBeVisible()
      await expect(participants).toHaveCount(4)
      await expect(header).not.toContainText(username)
      await expect(participants.filter({ hasText: username })).toHaveCount(0)
    })
  } finally {
    await conversationParticipantLimitsConfig.setFields({
      participants_per_conversation: previousLimit,
    })
  }
})
