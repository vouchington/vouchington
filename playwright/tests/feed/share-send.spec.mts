import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { createTestUser, followUser, insertTestPost } from '../../../backend/test-helpers/index.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { processFollowerDistributionChunk } from '../../../backend/services/follower-distributions/index.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  countManualSendNotifications,
  countPostFeedShares,
  findLatestFollowerDistributionId,
} from '../../helpers/follower-distribution.mts'

let sharerId = ''
let originalSharer: NonNullable<Awaited<ReturnType<typeof createTestUser>>>
let followerId = ''
let sharerUsername = ''
let sharedPostId = ''
let sharedPostSlug = ''
let sharedPostTitle = ''
let sendPostId = ''
let sendPostSlug = ''
let sendPostTitle = ''

async function processLatestPostDistribution(action: 'post_share' | 'post_send', postId: string) {
  await expect
    .poll(async () => {
      const distributionId = await findLatestFollowerDistributionId(sharerId, action, postId)
      if (!distributionId) return false

      const result = await processFollowerDistributionChunk(distributionId)
      return result.completed
    })
    .toBe(true)
}

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const random = randomSuffix()

  const creator = await createTestUser({ username: `share-creator-${random}` })
  const sharer = await createTestUser({ username: `share-sender-${random}` })
  const follower = await createTestUser({ username: `share-follower-${random}` })
  if (!creator || !sharer || !follower) {
    throw new Error('Failed to create test users')
  }

  sharerId = sharer.id
  originalSharer = sharer
  followerId = follower.id
  sharerUsername = sharer.username ?? ''
  if (!sharerId || !followerId || !sharerUsername) {
    throw new Error('Missing user credentials for share/send Playwright test')
  }
  await followUser(follower, sharer)

  sharedPostTitle = `Shared Post ${random}`
  sharedPostSlug = `shared-post-${random}`
  sharedPostId = await insertTestPost({
    title: sharedPostTitle,
    slug: sharedPostSlug,
    createdById: creator.id,
    markdown: 'Shared post body',
  })
  sendPostTitle = `Sent Post ${random}`
  sendPostSlug = `sent-post-${random}`
  sendPostId = await insertTestPost({
    title: sendPostTitle,
    slug: sendPostSlug,
    createdById: creator.id,
    markdown: 'Sent post body',
  })
})

test.describe('Feed Share And Send', () => {
  test('share with followers surfaces in the follower feed with attribution', async ({
    withMonitoredPage,
  }) => {
    await withMonitoredPage(async sharerPage => {
      await loginAsUser(sharerPage, sharerId)
      await navigateTo(sharerPage, `/discussion/${sharedPostSlug}`)

      // A closed dialog returns the focus to the menu button that opened it.
      const menuButton = sharerPage.getByTestId('post-detail-overflow-trigger')
      await menuButton.press('Enter')
      await sharerPage.getByRole('menuitem', { name: 'Share with a note' }).press('Enter')
      await expect(sharerPage.getByTestId('follower-note')).toBeEnabled()
      await sharerPage.keyboard.press('Escape')
      await expect(sharerPage.getByRole('dialog')).toHaveCount(0)
      await expect(menuButton).toBeFocused()

      await menuButton.click()
      await expect(sharerPage.getByTestId('post-detail-share-button')).toBeEnabled()
      await sharerPage.getByRole('menuitem', { name: 'Share with a note' }).click()
      await expect(sharerPage.getByRole('dialog')).toContainText('On your profile: Everyone')
      const note = sharerPage.getByTestId('follower-note')
      await expect(note).toBeEnabled()
      await note.pressSequentially('The final paragraph is worth reading.')
      await sharerPage.getByTestId('follower-send-dialog-send-button').click()
      await expect(sharerPage.locator('[data-sonner-toast][data-type="success"]')).toContainText(
        'Share queued',
      )
    })
    await processLatestPostDistribution('post_share', sharedPostId)

    const newcomer = await createTestUser({ username: `new-reader-${randomSuffix()}` })
    await followUser(newcomer, originalSharer)
    await withMonitoredPage(async reader => {
      await loginAsUser(reader, newcomer.id)
      await navigateTo(reader, `/user/${sharerUsername}`)
      const about = reader.getByTestId('user-profile-tab-about')
      await expect(about).toHaveAttribute('data-active', 'true')
      const selectedColor = await about.evaluate(tab => getComputedStyle(tab).backgroundColor)
      const shared = reader.getByTestId('user-profile-tab-shared')
      await shared.click()
      await expect(reader).toHaveURL(`/user/${sharerUsername}/shared`)
      await expect(shared).toHaveAttribute('aria-current', 'page')
      await expect(shared).toHaveCSS('background-color', selectedColor)
      await expect(reader.getByRole('link', { name: sharedPostTitle })).toBeVisible()
      await expect(reader.getByText('The final paragraph is worth reading.')).toBeVisible()
      await expect(reader.getByRole('link', { name: 'RSS feed' })).toHaveAttribute(
        'href',
        `/rss/users/${sharerId}/shared`,
      )
    })

    await expect
      .poll(() => countPostFeedShares(followerId, sharerId, sharedPostId))
      .toBeGreaterThan(0)

    await withMonitoredPage(async followerPage => {
      await loginAsUser(followerPage, followerId)
      await navigateTo(followerPage, '/feed/posts/friends')

      await expect(followerPage.getByTestId('shared-byline-label').first()).toBeVisible()
      await expect(followerPage.getByTestId('share-note')).toHaveText(
        'The final paragraph is worth reading.',
      )
      await expect(
        followerPage
          .getByTestId('shared-byline-user-link')
          .filter({ hasText: `@${sharerUsername}` }),
      ).toBeVisible()

      // Cover follower-share-more-actions-button / follower-share-menu-* on post-card surfaces
      await followerPage.getByTestId('follower-share-more-actions-button').first().click()
      await expect(followerPage.getByTestId('follower-share-menu-share').first()).toBeVisible()
      await expect(followerPage.getByTestId('follower-share-menu-send').first()).toBeVisible()
      await followerPage.keyboard.press('Escape')
    })
  })

  test('send to followers creates a notification for the follower', async ({
    withMonitoredPage,
  }) => {
    await withMonitoredPage(async sharerPage => {
      await loginAsUser(sharerPage, sharerId)
      await navigateTo(sharerPage, `/discussion/${sendPostSlug}`)

      await sharerPage.getByTestId('post-detail-overflow-trigger').click()
      await sharerPage.getByTestId('post-detail-send-button').click()
      await expect(sharerPage.getByTestId('follower-send-dialog-title')).toBeVisible()
      const note = sharerPage.getByTestId('follower-note')
      await expect(note).toBeEnabled()
      await note.pressSequentially('Start with the second section.')
      await sharerPage.getByTestId('follower-send-dialog-send-button').click()
      await expect(sharerPage.locator('[data-sonner-toast][data-type="success"]')).toContainText(
        'Send queued',
      )
    })
    await processLatestPostDistribution('post_send', sendPostId)

    await expect
      .poll(() => countManualSendNotifications(followerId, sharerId, sendPostId))
      .toBeGreaterThan(0)

    await withMonitoredPage(async followerPage => {
      await loginAsUser(followerPage, followerId)
      await navigateTo(followerPage, '/my/notifications')
      const inbox = followerPage.getByTestId('inbox-open-button')
      await expect(inbox).toBeEnabled()
      await inbox.click()
      await expect(followerPage.getByTestId('notification-row-note').first()).toHaveText(
        'Start with the second section.',
      )
      await followerPage.keyboard.press('Escape')

      // A report on the note quotes it, so the reader sees what moderators will receive.
      await followerPage.getByTestId('report-menu-kebab-trigger').first().click()
      await followerPage.getByTestId('report-menu-item').click()
      await expect(followerPage.getByTestId('reported-note')).toContainText(
        'Start with the second section.',
      )
      await followerPage.getByTestId('report-reason-spam').click()
      await followerPage.getByTestId('report-submit').click()
      await expect(followerPage.getByTestId('report-success-message')).toBeVisible()
    })
  })
})
