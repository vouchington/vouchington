import { navigateTo, reloadPage, waitForHydrated } from '../helpers/hydration.mts'
import { expect, test, type Page } from '../helpers/test.mts'
import { withCleanUser } from '../helpers/auth.mts'
import {
  createTestModmailThread,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '../../backend/test-helpers/index.mts'
import { updateCommunity } from '../../backend/services/communities/update.mts'
import { createFollowNotification } from '../../backend/services/notifications/create-follow-notification.mts'
import { createModmailNotifications } from '../../backend/services/notifications/create-modmail-notification.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'

async function addFollow(viewerId: string) {
  const follower = requireTestValue(
    await createTestUser({ username: `follower-${randomSuffix()}` }),
    'Expected a follower',
  )
  await createFollowNotification(viewerId, follower.id)
  return requireTestValue(follower.username, 'Follower username missing')
}

async function openUnreadFollow(page: Page) {
  const viewer = await withCleanUser(page)
  await addFollow(viewer.id)
  await navigateTo(page, '/my/notifications')
  await page.getByRole('button', { name: 'Open inbox, 1 unread', exact: true }).waitFor()
  return viewer.id
}

async function openInbox(page: Page) {
  const viewer = await openUnreadFollow(page)
  await page.getByTestId('inbox-open-button').click()
  await page.getByTestId('notification-row-open-compact').waitFor()
  return viewer
}

test.describe('/my/notifications page', () => {
  for (const { readTitle, deleteTitle, open, readButton, deleteButton } of [
    {
      readTitle:
        'a follow arriving after Mark all as read commits stays unread on repeat activation',
      deleteTitle: 'locks Delete while the notification write is pending',
      open: openUnreadFollow,
      readButton: 'notifications-header-mark-all-as-read',
      deleteButton: 'notification-row-delete-full',
    },
    {
      readTitle: 'a follow arriving during a pending inbox read stays unread',
      deleteTitle: 'locks Delete in the inbox while the write is pending',
      open: openInbox,
      readButton: 'inbox-button-mark-all-as-read',
      deleteButton: 'notification-row-delete-compact',
    },
  ]) {
    test(readTitle, async ({ page }) => {
      const viewerId = await open(page)
      const control = page.getByTestId(readButton)
      const readAllCommitTimeoutMs = 5000
      const committed = Promise.withResolvers<boolean>()
      const release = Promise.withResolvers<void>()
      let requests = 0
      await page.route('**/api/v1/my/notifications/read-all', async route => {
        if (route.request().method() !== 'POST') return route.continue()
        requests++
        const response = await route.fetch()
        committed.resolve(response.ok())
        await release.promise
        await route.fulfill({ response })
      })

      let follower: string
      try {
        await control.click()

        await test.step(
          'POST /api/v1/my/notifications/read-all commits before the next follow',
          async () => expect(await committed.promise).toBe(true),
          { timeout: readAllCommitTimeoutMs },
        )

        follower = await addFollow(viewerId)
        await expect(control).toBeDisabled()
        await expect(control).toHaveAttribute('aria-busy', 'true')
        // Deliver a second pointer press even though the native button is disabled.
        await control.hover()
        await page.mouse.down()
        await page.mouse.up()
      } finally {
        release.resolve()
      }

      await expect(page.getByTestId('notification-unread-indicator')).toHaveCount(0)
      await reloadPage(page)
      const follows = page.getByTestId('notification-item-follow')
      await expect(follows).toHaveCount(2)
      await expect(page.getByTestId('notification-unread-indicator')).toHaveCount(1)
      await expect(
        follows.filter({ hasText: `@${follower}` }).getByTestId('notification-unread-indicator'),
      ).toBeVisible()
      expect(requests).toBe(1)
    })

    test(deleteTitle, async ({ page }) => {
      await open(page)
      const control = page.getByTestId(deleteButton)
      const release = Promise.withResolvers<void>()
      let requests = 0
      await page.route('**/api/v1/my/notifications/*', async route => {
        if (route.request().method() !== 'DELETE') return route.continue()
        requests++
        await release.promise
        await route.continue()
      })
      try {
        await control.click()
        await expect(control).toBeDisabled()
        await expect(control).toHaveAttribute('aria-busy', 'true')
        await page.keyboard.press('Enter')
      } finally {
        release.resolve()
      }
      await expect(page.getByTestId('notification-unread-indicator')).toHaveCount(0)
      await expect(page.getByTestId('notification-item-follow')).toHaveCount(0)
      expect(requests).toBe(1)
    })
  }

  test('finishing the second inbox delete keeps the first busy', async ({ page }) => {
    const viewer = await withCleanUser(page)
    await addFollow(viewer.id)
    await addFollow(viewer.id)
    await navigateTo(page, '/my/notifications')
    await page.getByTestId('inbox-open-button').click()
    const buttons = page.getByTestId('notification-row-delete-compact')
    await expect(buttons).toHaveCount(2)
    const first = Promise.withResolvers<void>()
    const second = Promise.withResolvers<void>()
    let requests = 0
    await page.route('**/api/v1/my/notifications/*', async route => {
      if (route.request().method() !== 'DELETE') return route.continue()
      requests++
      await (requests === 1 ? first : second).promise
      await route.continue()
    })
    try {
      await buttons.first().click()
      await expect.poll(() => requests).toBe(1)
      await buttons.last().click()
      await expect(buttons.last()).toBeDisabled()
      await expect(buttons.first()).toBeDisabled()
      second.resolve()
      await expect(buttons).toHaveCount(1)
      await expect(buttons).toBeDisabled()
      await expect(buttons).toHaveAttribute('aria-busy', 'true')
    } finally {
      second.resolve()
      first.resolve()
    }
    await expect(buttons).toHaveCount(0)
    expect(requests).toBe(2)
  })

  test('marking everything read in the inbox clears the dot on the open page', async ({ page }) => {
    await openUnreadFollow(page)
    await page.getByTestId('inbox-open-button').click()
    await page.getByTestId('inbox-button-mark-all-as-read').click()
    await expect(page.getByTestId('notification-row-open-compact')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('inbox-open-button')).toHaveAccessibleName('Open inbox')
    await expect(page.getByTestId('notification-item-follow')).toBeVisible()
    await expect(page.getByTestId('notification-unread-indicator')).toHaveCount(0)
  })

  test('deleting in the inbox removes the row from the open page', async ({ page }) => {
    await openUnreadFollow(page)
    await page.getByTestId('inbox-open-button').click()
    await page.getByTestId('notification-row-delete-compact').click()
    await expect(page.getByTestId('notification-row-open-compact')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('inbox-open-button')).toHaveAccessibleName('Open inbox')
    await expect(page.getByTestId('notification-item-follow')).toHaveCount(0)
  })

  test('deleting the only unread row on the page clears the inbox badge', async ({ page }) => {
    await openUnreadFollow(page)
    await expect(page.getByTestId('notification-unread-indicator')).toBeVisible()
    await expect(page.getByTestId('inbox-open-button')).toHaveAccessibleName('Open inbox, 1 unread')
    await page.getByTestId('notification-row-delete-full').click()
    await expect(page.getByTestId('notification-item-follow')).toHaveCount(0)
    await expect(page.getByTestId('inbox-open-button')).toHaveAccessibleName('Open inbox')
  })

  test('opens a follow notification, lands on the follower profile, and marks it read', async ({
    page,
  }) => {
    const viewer = await withCleanUser(page)
    const follower = requireTestValue(
      await createTestUser({ username: `pw-notif-follower-${randomSuffix()}` }),
      'Failed to create follower',
    )
    const followerUsername = requireTestValue(follower.username, 'Follower username missing')
    await createFollowNotification(viewer.id, follower.id)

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
        (response.request().headers().referer ?? '').includes(`/user/${follower.id}`),
    )
    await openButton.click()

    await expect(page).toHaveURL(`/user/${follower.id}`)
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
    await createFollowNotification(viewer.id, follower.id)

    await navigateTo(page, '/topics')
    await page.getByTestId('inbox-open-button').press('Enter')
    const inbox = page.getByRole('dialog', { name: 'Inbox' })
    await expect(inbox).toBeVisible()
    await inbox.getByTestId('notification-row-open-compact').press('Enter')

    await expect(page).toHaveURL(`/user/${follower.id}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(inbox).toHaveCount(0)
  })

  test('opens a modmail notification after the community changes its address', async ({ page }) => {
    const viewer = await withCleanUser(page)
    const suffix = randomSuffix()
    const owner = requireTestValue(await createTestUser(), 'Failed to create community owner')
    const community = await insertTestCommunity({
      createdById: owner.id,
      slug: `pw-modmail-notice-${suffix}`,
      name: `Garden Club ${suffix}`,
    })
    const member = await insertTestCommunityMember({
      communityId: community.id,
      userId: owner.id,
      role: 'owner',
    })
    const thread = await createTestModmailThread({
      communityId: community.id,
      subjectUserId: viewer.id,
      modUserId: owner.id,
    })
    await createModmailNotifications([viewer.id], thread.id, community.id)
    await updateCommunity(owner, community.id, { slug: `pw-modmail-renamed-${suffix}` }, member)

    await navigateTo(page, '/my/notifications')
    await page.getByTestId('notification-row-open-full').click()

    await expect(page.getByTestId('modmail-thread-view')).toBeVisible()
    await expect(page).toHaveTitle(new RegExp(`Garden Club ${suffix}`))
    await waitForHydrated(page)
    await page.getByTestId('modmail-compose-input').fill('Thanks, I will be there on Saturday.')
    await page.getByTestId('modmail-send-button').click()
    await expect(page.getByTestId('modmail-thread-messages')).toContainText(
      'Thanks, I will be there on Saturday.',
    )
  })
})
