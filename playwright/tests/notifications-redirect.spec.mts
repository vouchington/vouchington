import { expect, test } from '../helpers/test.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'
import { navigateTo } from '../helpers/hydration.mts'
import { withCleanUser } from '../helpers/auth.mts'
import {
  createTestManualPostNotification,
  createTestPost,
  createTestUser,
  getNotificationById,
} from '../../backend/test-helpers/index.mts'

test.describe('Notifications redirect', () => {
  test('follows /notification-redirect to target post, marks notification read, and saves post', async ({
    page,
  }) => {
    const suffix = randomSuffix()
    const recipient = await withCleanUser(page)
    const sender = requireTestValue(
      await createTestUser({ username: `notif-sender-${suffix}` }),
      'Failed to create notification sender',
    )
    const post = requireTestValue(
      await createTestPost({ user: sender }),
      'Failed to create notification post',
    )
    const notificationId = await createTestManualPostNotification({
      userId: recipient.id,
      sentByUserId: sender.id,
      postId: post.id,
    })

    // ast-grep-ignore: playwright-no-query-string-navigation -- notification deep-link redirect trampoline requires ?notification_id= query parameter
    await navigateTo(page, `/notification-redirect?notification_id=${notificationId}`)

    await expect(page).toHaveURL(/\/discussion\//)
    await expect(page.getByTestId('post-detail-heading')).toContainText(post.title ?? '')

    const notification = requireTestValue(
      await getNotificationById(notificationId),
      'Expected notification row to exist after redirect',
    )
    expect(notification.read_at).not.toBeNull()

    const saveButton = page.getByTestId('post-save-button')
    await expect(saveButton).toBeEnabled()
    await saveButton.click()
    await expect(saveButton).toHaveAttribute('aria-pressed', 'true')
  })
})
