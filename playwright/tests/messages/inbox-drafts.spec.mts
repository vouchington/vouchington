import { randomSuffix } from '@vouchington/playwright'
import {
  createTestUser,
  createTestGroupConversation,
} from '../../../backend/test-helpers/index.mts'
import { createFollowNotification } from '../../../backend/services/notifications/create-follow-notification.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { expect, test } from '../../helpers/test.mts'

for (const { title, viewAll } of [
  { title: 'View all asks before leaving a new message draft', viewAll: true },
  { title: 'opening a follow asks before leaving a thread draft', viewAll: false },
]) {
  test(title, async ({ page }) => {
    const viewer = await withCleanUser(page)
    const friend = await createTestUser({ username: `friend-${randomSuffix()}` })
    const thread = await createTestGroupConversation({
      createdById: viewer.id,
      memberUserIds: [friend.id],
    })
    await createFollowNotification(viewer.id, friend.id)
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

    await expect(page).toHaveURL(viewAll ? '/my/notifications' : `/user/${friend.id}`)
  })
}
