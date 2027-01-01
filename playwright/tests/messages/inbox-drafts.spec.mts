import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  createTestGroupConversation,
} from '../../../backend/test-helpers/index.mts'
import { createFollowNotification } from '../../../backend/services/notifications/create-follow-notification.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { expect, test, type Page } from '../../helpers/test.mts'

async function navigateWithDraft(page: Page, destination: 'all' | 'follow') {
  const viewer = await withCleanUser(page)
  const friend = await createTestUser({ username: `friend-${randomSuffix()}` })
  const thread = await createTestGroupConversation({
    createdById: viewer.id,
    memberUserIds: [friend.id],
  })
  await createFollowNotification(viewer.id, friend.id)
  const viewAll = destination === 'all'
  await navigateTo(page, viewAll ? '/messages/new' : `/messages/${thread.id}`)
  const input = page.getByTestId(viewAll ? 'new-message-body-input' : 'dm-compose-input')
  await input.fill('Should we meet on Sunday?')
  const dialog = page.getByRole('alertdialog')
  await page.getByTestId('inbox-open-button').click()
  await page.getByTestId('inbox-view-all-button').click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(input).toHaveValue('Should we meet on Sunday?')
  await page.getByTestId('inbox-open-button').click()
  await page
    .getByTestId(viewAll ? 'inbox-view-all-button' : 'notification-row-open-compact')
    .click()
  await dialog.getByRole('button', { name: 'Leave', exact: true }).click()
  return friend.id
}

test('View all asks before leaving a new message draft', async ({ page }) => {
  await navigateWithDraft(page, 'all')
  await expect(page).toHaveURL('/my/notifications')
})

test('opening a follow asks before leaving a thread draft', async ({ page }) => {
  const id = await navigateWithDraft(page, 'follow')
  await expect(page).toHaveURL(`/user/${id}`)
})
