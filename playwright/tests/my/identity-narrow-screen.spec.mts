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
})
