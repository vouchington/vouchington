import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { type Page, expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { getAsideLocator } from '../../helpers/aside-locator.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'

function randomUsernameSuffix(): string {
  return randomSuffix().replaceAll(/[0-9]/g, digit =>
    String.fromCodePoint('a'.codePointAt(0)! + Number(digit)),
  )
}

function waitForBookmarkAction(page: Page, method: 'PUT' | 'DELETE', action: 'block' | 'mute') {
  return page.waitForResponse(
    r =>
      r.ok() &&
      r.request().method() === method &&
      r.url().includes('/api/v1/bookmarks/user/') &&
      r.url().endsWith(`/${action}`),
  )
}

test.describe('Blocked and muted user lists', () => {
  test('blocks a user from their profile, sees them on the blocked list, and unblocks them', async ({
    page,
  }) => {
    const suffix = randomUsernameSuffix()
    await withCleanUser(page, {
      username: `bl-viewer-${suffix}`,
    })

    const target = requireTestValue(
      await createTestUser({ username: `bl-target-${suffix}` }),
      'Failed to create block target user',
    )

    await navigateTo(page, `/user/${target.username}`)

    const blockButton = getAsideLocator(page, 'user-block-button')
    await expect(blockButton).toBeEnabled()
    await expect(blockButton).toContainText('Block')

    const blockResponse = waitForBookmarkAction(page, 'PUT', 'block')
    await blockButton.click()
    await blockResponse

    await expect(blockButton).toContainText('Blocked')

    await ensureSidebarOpen(page)
    const blockedNavLink = page.getByTestId('sidebar-nav-my-users-blocked')
    await expect(blockedNavLink).toBeVisible()
    await blockedNavLink.click()

    await expect(page).toHaveURL('/my/users/blocked')
    const row = page.getByTestId('user-list-item').filter({ hasText: `@${target.username}` })
    await expect(row).toBeVisible()

    const unblockButton = row.getByTestId('relation-management-action')
    await expect(unblockButton).toBeEnabled()

    const unblockResponse = waitForBookmarkAction(page, 'DELETE', 'block')
    await unblockButton.click()
    await unblockResponse

    await expect(row).toHaveCount(0)
    await expect(page.getByTestId('empty-state')).toBeVisible()
    await expect(page.getByTestId('empty-state-title')).toContainText('No blocked users')

    await reloadPage(page)
    await expect(page.getByTestId('empty-state-title')).toContainText('No blocked users')
  })

  test('mutes a user from their profile, sees them on the muted list, and unmutes them', async ({
    page,
  }) => {
    const suffix = randomUsernameSuffix()
    await withCleanUser(page, {
      username: `mu-viewer-${suffix}`,
    })

    const target = requireTestValue(
      await createTestUser({ username: `mu-target-${suffix}` }),
      'Failed to create mute target user',
    )

    await navigateTo(page, `/user/${target.username}`)

    const muteButton = getAsideLocator(page, 'user-mute-button')
    await expect(muteButton).toBeEnabled()
    await expect(muteButton).toContainText('Mute')

    const muteResponse = waitForBookmarkAction(page, 'PUT', 'mute')
    await muteButton.click()
    await muteResponse

    await expect(muteButton).toContainText('Muted')

    await ensureSidebarOpen(page)
    const mutedNavLink = page.getByTestId('sidebar-nav-my-users-muted')
    await expect(mutedNavLink).toBeVisible()
    await mutedNavLink.click()

    await expect(page).toHaveURL('/my/users/muted')
    const row = page.getByTestId('user-list-item').filter({ hasText: `@${target.username}` })
    await expect(row).toBeVisible()

    const unmuteButton = row.getByTestId('relation-management-action')
    await expect(unmuteButton).toBeEnabled()

    const unmuteResponse = waitForBookmarkAction(page, 'DELETE', 'mute')
    await unmuteButton.click()
    await unmuteResponse

    await expect(row).toHaveCount(0)
    await expect(page.getByTestId('empty-state')).toBeVisible()
    await expect(page.getByTestId('empty-state-title')).toContainText('No muted users')

    await reloadPage(page)
    await expect(page.getByTestId('empty-state-title')).toContainText('No muted users')
  })
})
