import { navigateTo } from '../../helpers/hydration.mts'
import { randomUUID } from 'node:crypto'
import { type Page, expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { insertSessionReferralAttribution } from '../../../backend/test-helpers/entities/attributions.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'

async function signInWithReferredSignup(page: Page): Promise<string> {
  const referrer = await withCleanUser(page)
  const referred = requireTestValue(
    await createTestUser({ username: `pw-referred-${randomSuffix()}` }),
    'Failed to create referred user',
  )
  await insertSessionReferralAttribution(
    randomUUID(),
    referrer.id,
    `https://voucha.ai/referral-programs/${'x'.repeat(60)}`,
    referred.id,
  )
  return requireTestValue(referred.username, 'Referred user has no username')
}

test.describe('My Referrals', () => {
  test('shows a referred signup click and opens the referred user profile', async ({ page }) => {
    const username = await signInWithReferredSignup(page)
    await navigateTo(page, '/my/referrals')

    await expect(page.getByTestId('referrals-page-heading')).toBeVisible()
    await expect(page.getByTestId('referrals-page-description')).toBeVisible()
    // Referrals is a standalone page, not part of settings nav tab groups
    await expect(page.getByTestId('settings-nav-account-tab')).toBeHidden()
    await expect(page.getByTestId('referral-clicks-landing-url')).toBeVisible()

    await page.getByRole('link', { name: `@${username}` }).click()

    await expect(page).toHaveURL(`/user/${username}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  // Kept apart from the link test: resizing animates the sidebars, which moves the link mid-click.
  test('scrolls only the table sideways at 320px', async ({ page }) => {
    await signInWithReferredSignup(page)
    // A 1280px window at 400% zoom.
    await page.setViewportSize({ width: 320, height: 800 })
    await navigateTo(page, '/my/referrals')

    const table = page.getByRole('region', { name: 'Referrals' })
    await expect(table).toBeVisible()
    await expect
      .poll(() => table.evaluate(region => region.scrollWidth - region.clientWidth))
      .toBeGreaterThan(0)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
  })
})
