import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { randomSuffix } from '@vouchington/playwright'
import {
  addVerifiedEmailForUser,
  setPrimaryEmailForUser,
} from '../../../backend/test-helpers/entities/email-addresses.mts'
import {
  connectTestOAuthAccount,
  insertTestOAuthAccount,
} from '../../../backend/test-helpers/entities/oauth-accounts.mts'
import { insertTestBlueskyLinkedAccount } from '../../../backend/test-helpers/entities/bluesky-linked-accounts.mts'
import { insertTestPasskey } from '../../../backend/test-helpers/entities/passkeys.mts'
import { insertTestTotpAuthenticator } from '../../../backend/test-helpers/entities/totp.mts'
import { insertTestUserSession } from '../../../backend/test-helpers/entities/user-sessions.mts'
import { insertTestSessionMcpGrant } from '@voucha/test-helpers/services/oauth-authorization-server/session-mcp-grant'

test.describe('My Identity page on a narrow phone', () => {
  test('long email addresses wrap inside a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    // An address has no spaces, so only the page's own styles can break it.
    const longAddress = (kind: string) =>
      `tests+${kind}-${'w'.repeat(40)}-${randomSuffix()}@voucha.ai`
    const primary = longAddress('primary')
    const secondary = longAddress('second')
    const linked = longAddress('linked')
    await setPrimaryEmailForUser(user.id, primary)
    await addVerifiedEmailForUser(user.id, secondary)
    const providerUserId = `pw-github-${randomSuffix()}`
    await insertTestOAuthAccount('github', providerUserId, linked)
    await connectTestOAuthAccount('github', user.id, providerUserId)
    await navigateTo(page, '/my/identity')

    for (const address of [primary, secondary, linked]) {
      await expect(page.getByText(address, { exact: true })).toBeVisible()
    }
    await expect(page.getByTestId('email-list-set-primary').first()).toBeVisible()
    await expect(page.getByTestId('oauth-connection-disconnect')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })

  test('long Bluesky handle wraps inside a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    const handle = `${'w'.repeat(40)}-${randomSuffix()}.bsky.social`
    await insertTestBlueskyLinkedAccount({ userId: user.id, handle })
    await navigateTo(page, '/my/identity')

    await expect(page.getByTestId('bluesky-connection-handle')).toHaveText(handle)
    await expect(page.getByTestId('bluesky-connection-disconnect-button')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })

  test('long passkey name wraps inside a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    const passkey = await insertTestPasskey(user.id, `${'w'.repeat(40)}-${randomSuffix()}`)
    await navigateTo(page, '/my/identity')

    const item = page.getByTestId(`passkey-item-${passkey.id}`)
    await expect(item.getByTestId('passkey-name')).toHaveText(passkey.name)
    await expect(item.getByTestId('passkey-rename-button')).toBeVisible()
    await expect(item.getByTestId('passkey-remove-button')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })

  test('long authenticator name wraps inside a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    const authenticator = await insertTestTotpAuthenticator(
      user.id,
      `${'w'.repeat(40)}-${randomSuffix()}`,
    )
    await navigateTo(page, '/my/identity')

    const item = page.getByTestId(`totp-authenticator-item-${authenticator.id}`)
    await expect(item.getByTestId('totp-authenticator-name')).toHaveText(authenticator.name)
    await expect(item.getByTestId('totp-rename-button')).toBeVisible()
    await expect(item.getByTestId('totp-remove-button')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })

  test('long active session device name wraps inside a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    const deviceName = `device-${'w'.repeat(40)}-${randomSuffix()}`
    const session = await insertTestUserSession({ userId: user.id, deviceName })
    await navigateTo(page, '/my/identity')

    const item = page.getByTestId(`active-session-item-${session.id}`)
    await expect(item).toContainText(deviceName)
    await expect(item.getByTestId('active-session-sign-out-button')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })

  test('long active session MCP client name wraps inside a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    const user = await withCleanUser(page)
    const clientName = `mcp-${'w'.repeat(40)}-${randomSuffix()}`
    const session = await insertTestUserSession({
      userId: user.id,
      deviceName: 'Playwright MCP device',
      authOrigin: 'native',
    })
    await insertTestSessionMcpGrant(user, session, clientName)
    await navigateTo(page, '/my/identity')

    const item = page.getByTestId(`active-session-item-${session.id}`)
    await expect(item).toContainText(clientName)
    await expect(item.getByTestId('active-session-row-revoke-mcp-access')).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })
})
