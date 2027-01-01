import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  createTestGroupConversation,
} from '../../../backend/test-helpers/index.mts'

let ownerUserId = ''
let memberUserId = ''
let viewConvId = ''
let addParticipantConvId = ''
let removeConvId = ''
let leaveConvId = ''
let policyConvId = ''
let memberViewConvId = ''
let inviteeSuffix = ''

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = randomSuffix()
  inviteeSuffix = suffix

  const owner = await createTestUser({ username: `gdm-owner-${suffix}` })
  if (!owner) throw new Error('Failed to create owner user')
  ownerUserId = owner.id

  const member = await createTestUser({ username: `gdm-member-${suffix}` })
  if (!member) throw new Error('Failed to create member user')
  memberUserId = member.id

  const invitee = await createTestUser({ username: `gdm-invitee-${suffix}` })
  if (!invitee) throw new Error('Failed to create invitee user')

  // Separate conversations per mutating test so tests are independent
  ;[viewConvId, addParticipantConvId, removeConvId, leaveConvId, policyConvId, memberViewConvId] =
    await Promise.all(
      Array.from({ length: 6 }, () =>
        createTestGroupConversation({
          createdById: ownerUserId,
          memberUserIds: [memberUserId],
        }).then(c => c.id),
      ),
    )
})

test.describe('New message compose page', () => {
  test('shows new message button on inbox', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, '/messages')

    await expect(page.getByTestId('new-message-button')).toBeVisible()
  })

  test('compose: pick recipient and send message', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, '/messages/new')

    await expect(page.getByTestId('new-message-form')).toBeVisible()
    await expect(page.getByTestId('recipient-picker')).toBeVisible()

    // Search member by unique suffix; since suffix is in username, only test users appear
    await page
      .getByTestId('recipient-picker-input')
      .pressSequentially(`gdm-member-${inviteeSuffix}`)
    await expect(page.getByTestId('recipient-picker-item').first()).toBeVisible()
    await page.getByTestId('recipient-picker-item').first().click()

    await expect(page.getByTestId('recipient-chip').first()).toBeVisible()
    await expect(page.getByTestId('remove-recipient-button').first()).toBeVisible()

    await page.getByTestId('remove-recipient-button').first().click()
    await expect(page.getByTestId('recipient-chip')).toBeHidden()

    await page
      .getByTestId('recipient-picker-input')
      .pressSequentially(`gdm-member-${inviteeSuffix}`)
    await expect(page.getByTestId('recipient-picker-item').first()).toBeVisible()
    await page.getByTestId('recipient-picker-item').first().click()

    await page.getByTestId('new-message-body-input').fill('Hello group!')
    await expect(page.getByTestId('new-message-submit-button')).toBeEnabled()
    await page.getByTestId('new-message-submit-button').click()

    await expect(page).toHaveURL(/\/messages\/[a-z0-9-]+$/)
    await expect(page.getByTestId('messages-conversation-link').first()).toContainText(
      `gdm-member-${inviteeSuffix}`,
    )
  })
})

test.describe('New message after a failed send', () => {
  test.use({
    allowErrorToasts: 'Asserts recovery after the first message send fails',
    expectedServerErrors: [
      {
        pattern: /\/api\/v1\/my\/messages\/[^/]+\/messages/,
        reason: 'Mocked 500 for the first send',
      },
    ],
  })

  test('sending again uses the group that was already created', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, '/messages/new')
    for (const name of ['member', 'invitee']) {
      await page
        .getByTestId('recipient-picker-input')
        .pressSequentially(`gdm-${name}-${inviteeSuffix}`)
      await page.getByTestId('recipient-picker-item').first().click()
    }
    await page.getByTestId('new-message-body-input').fill('Hello again!')

    const createdIds: string[] = []
    page.on('response', async response => {
      if (
        response.request().method() === 'POST' &&
        response.status() === 201 &&
        new URL(response.url()).pathname === '/api/v1/my/messages'
      )
        createdIds.push(
          ((await response.json()) as { conversation: { id: string } }).conversation.id,
        )
    })
    // Fault injection: only the first message send fails.
    await page.route(
      /\/api\/v1\/my\/messages\/[^/]+\/messages$/,
      route => route.fulfill({ status: 500, json: { code: 'INTERNAL_ERROR' } }),
      { times: 1 },
    )

    await page.getByTestId('new-message-submit-button').click()
    await expect(page.getByText('Failed to send message')).toBeVisible()
    await page.getByTestId('new-message-submit-button').click()

    await expect(page).toHaveURL(/\/messages\/[0-9a-f-]{36}$/)
    expect(createdIds).toStrictEqual([new URL(page.url()).pathname.split('/').at(-1)])
  })
})

test.describe('Group DM thread — owner view', () => {
  test('shows group thread header and participants panel with items', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/messages/${viewConvId}`)

    await expect(page.getByTestId('group-thread-header')).toBeVisible()
    await expect(page.getByTestId('participants-panel')).toBeVisible()
    await expect(page.getByTestId('participant-item')).toHaveCount(2)
  })

  test('owner sees add button and policy toggles', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/messages/${viewConvId}`)

    await expect(page.getByTestId('add-participant-button')).toBeVisible()
    await expect(page.getByTestId('policy-owner-only')).toBeVisible()
    await expect(page.getByTestId('policy-all-members')).toBeVisible()
  })

  test('adding a participant refreshes the roster after a member leaves', async ({
    page,
    withMonitoredPage,
  }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/messages/${addParticipantConvId}`)

    const header = page.getByTestId('group-thread-header')
    const member = `gdm-member-${inviteeSuffix}`
    await expect(header).toContainText(member)
    await withMonitoredPage(async memberPage => {
      await loginAsUser(memberPage, memberUserId)
      await navigateTo(memberPage, `/messages/${addParticipantConvId}`)
      await memberPage.getByTestId('leave-conversation-button').click()
      await expect(memberPage).toHaveURL('/messages')
    })

    await page.getByTestId('add-participant-button').click()
    await expect(page.getByTestId('participants-panel-cancel-add')).toBeVisible()
    await page
      .getByTestId('add-participant-input')
      .pressSequentially(`gdm-invitee-${inviteeSuffix}`)
    await expect(page.getByTestId('add-participant-item').first()).toBeVisible()
    await page.getByTestId('add-participant-item').first().click()

    const invitee = `gdm-invitee-${inviteeSuffix}`
    await expect(header).toContainText(invitee)
    await expect(header).not.toContainText(member)
    await expect(page.getByTestId('participants-panel')).toContainText(invitee)
    await expect(page.getByTestId('participants-panel')).not.toContainText(member)
    await expect(page.getByTestId('participant-item')).toHaveCount(2)
  })

  test('remove participant with confirm step', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/messages/${removeConvId}`)

    await expect(page.getByTestId('participant-item')).toHaveCount(2)
    await page.getByTestId('remove-participant-button').first().click()
    await expect(page.getByTestId('confirm-remove-participant')).toBeVisible()
    await expect(page.getByTestId('participants-panel-cancel-remove')).toBeVisible()
    await page.getByTestId('confirm-remove-participant').click()

    await expect(page.getByTestId('participant-item')).toHaveCount(1)
  })

  test('policy toggle switches active state', async ({ page }) => {
    await loginAsUser(page, ownerUserId)
    await navigateTo(page, `/messages/${policyConvId}`)

    await expect(page.getByTestId('policy-owner-only')).toBeVisible()
    await expect(page.getByTestId('policy-all-members')).toBeVisible()

    const responsePromise = page.waitForResponse(
      resp => resp.url().includes('/api/v1/my/messages/') && resp.request().method() === 'PATCH',
    )
    await page.getByTestId('policy-all-members').click()
    const response = await responsePromise
    expect(response.status()).toBe(200)
  })
})

test.describe('Group DM thread — member view', () => {
  test('shows leave button; no add button with default owner-only policy', async ({ page }) => {
    await loginAsUser(page, memberUserId)
    await navigateTo(page, `/messages/${memberViewConvId}`)

    await expect(page.getByTestId('leave-conversation-button')).toBeVisible()
    await expect(page.getByTestId('add-participant-button')).toBeHidden()
  })

  test('member can leave conversation', async ({ page, withMonitoredPage }) => {
    await loginAsUser(page, memberUserId)
    await navigateTo(page, `/messages/${leaveConvId}`)

    const responsePromise = page.waitForResponse(
      resp =>
        resp.url().includes(`/api/v1/my/messages/${leaveConvId}/participants/`) &&
        resp.request().method() === 'DELETE',
    )
    await page.getByTestId('leave-conversation-button').click()
    const response = await responsePromise
    expect(response.status()).toBe(204)

    await expect(page).toHaveURL('/messages')

    // The member must actually be removed from the conversation, not just
    // navigated away — confirm the owner now sees one fewer participant.
    await withMonitoredPage(async ownerPage => {
      await loginAsUser(ownerPage, ownerUserId)
      await navigateTo(ownerPage, `/messages/${leaveConvId}`)
      await expect(ownerPage.getByTestId('participant-item')).toHaveCount(1)
    })
  })
})
