import { navigateTo } from '../helpers/hydration.mts'
import { expect, test } from '../helpers/test.mts'
import { withCleanUser } from '../helpers/auth.mts'
import { createTestUser } from '../../backend/test-helpers/index.mts'
import { createFollowNotification } from '../../backend/services/notifications/create-follow-notification.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'

test.describe('/my/notifications page', () => {
  test('opens a follow notification, lands on the follower profile, and marks it read', async ({
    page,
  }) => {
    const viewer = await withCleanUser(page)
    const follower = requireTestValue(
      await createTestUser({ username: `pw-notif-follower-${randomSuffix()}` }),
      'Failed to create follower',
    )
    const followerUsername = requireTestValue(follower.username, 'Follower username missing')
    await createFollowNotification(viewer.id, follower.id, followerUsername)

    await navigateTo(page, '/my/notifications')

    const item = page.getByTestId('notification-item-follow')
    await expect(item).toBeVisible()
    await expect(item.getByTestId('notification-item-title')).toContainText(`@${followerUsername}`)
    await expect(item.getByTestId('notification-unread-indicator')).toBeVisible()

    const openButton = item.getByTestId('notification-row-open-full')
    await expect(openButton).toBeEnabled()
    const inboxReadyPromise = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/my/notifications/unread') &&
        response.request().method() === 'GET' &&
        response.status() === 200 &&
        (response.request().headers().referer ?? '').includes(`/user/${followerUsername}`),
    )
    await openButton.click()

    await expect(page).toHaveURL(`/user/${followerUsername}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await inboxReadyPromise

    const inboxOpenButton = page.getByTestId('inbox-open-button')
    await expect(inboxOpenButton).toBeVisible()
    await expect(inboxOpenButton).toBeEnabled()
    await inboxOpenButton.press('Enter')

    const viewAllButton = page.getByTestId('inbox-view-all-button')
    await expect(viewAllButton).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Inbox' })).toBeVisible()
    // The focus starts on the first control, and Shift+Tab wraps to the last one.
    await page.keyboard.press('Shift+Tab')
    await expect(viewAllButton).toBeFocused()
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL('/my/notifications')
    const reloadedItem = page.getByTestId('notification-item-follow')
    await expect(reloadedItem).toBeVisible()
    await expect(reloadedItem.getByTestId('notification-unread-indicator')).toHaveCount(0)
  })

  test('closes the inbox after a notification in it is opened', async ({ page }) => {
    const viewer = await withCleanUser(page)
    const follower = requireTestValue(
      await createTestUser({ username: `pw-inbox-follower-${randomSuffix()}` }),
      'Failed to create follower',
    )
    const followerUsername = requireTestValue(follower.username, 'Follower username missing')
    await createFollowNotification(viewer.id, follower.id, followerUsername)

    await navigateTo(page, '/topics')
    await page.getByTestId('inbox-open-button').press('Enter')
    const inbox = page.getByRole('dialog', { name: 'Inbox' })
    await expect(inbox).toBeVisible()
    await inbox.getByTestId('notification-row-open-compact').press('Enter')

    await expect(page).toHaveURL(`/user/${followerUsername}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(inbox).toHaveCount(0)
  })
})
