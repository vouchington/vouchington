import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page, type WithMonitoredPage } from '../../helpers/test.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import {
  createTestUser,
  createTestGroupConversation,
} from '../../../backend/test-helpers/index.mts'

async function confirmRemovalAfterLeave(
  page: Page,
  withMonitoredPage: WithMonitoredPage,
  targetName: 'departed' | 'other',
) {
  const sameTarget = targetName === 'departed'
  const suffix = randomSuffix()
  const owner = requireTestValue(await createTestUser(), 'Expected owner')
  const departed = requireTestValue(
    await createTestUser({ username: `dm-departed-${suffix}` }),
    'Expected departing member',
  )
  const other = requireTestValue(
    await createTestUser({ username: `dm-other-${suffix}` }),
    'Expected other member',
  )
  const group = await createTestGroupConversation({
    createdById: owner.id,
    memberUserIds: [departed.id, other.id],
  })
  const target = sameTarget ? departed : other
  const path = `/messages/${group.id}`
  await loginAsUser(page, owner.id)
  await navigateTo(page, path)
  const rows = page.getByTestId('participant-item')
  const header = page.getByTestId('group-thread-header')
  const sidebar = page.getByTestId('messages-conversation-link')
  await expect(sidebar).toContainText(String(departed.username))
  await expect(rows).toHaveCount(3)
  await rows
    .filter({ hasText: `@${target.username}` })
    .getByTestId('remove-participant-button')
    .click()
  await withMonitoredPage(async memberPage => {
    await loginAsUser(memberPage, departed.id)
    await navigateTo(memberPage, path)
    await memberPage.getByTestId('leave-conversation-button').click()
    await expect(memberPage).toHaveURL('/messages')
  })
  const response = page.waitForResponse(
    r => r.request().method() === 'DELETE' && r.url().endsWith(`${path}/participants/${target.id}`),
  )
  await page.getByTestId('confirm-remove-participant').click()
  expect((await response).status()).toBe(sameTarget ? 404 : 204)
  await expect(rows).toHaveCount(sameTarget ? 2 : 1)
  await expect(rows.filter({ hasText: `@${departed.username}` })).toHaveCount(0)
  await expect(header).not.toContainText(`@${departed.username}`)
  await expect(sidebar).not.toContainText(String(departed.username))
  return { header, other }
}

test('removing a second member after a departure clears both from the roster', async ({
  page,
  withMonitoredPage,
}) => {
  const { header, other } = await confirmRemovalAfterLeave(page, withMonitoredPage, 'other')
  await expect(header).not.toContainText(`@${other.username}`)
})

test('confirming removal after the target leaves keeps the other member', async ({
  page,
  withMonitoredPage,
}) => {
  const { header, other } = await confirmRemovalAfterLeave(page, withMonitoredPage, 'departed')
  await expect(header).toContainText(`@${other.username}`)
})
