import { navigateTo } from '../../helpers/hydration.mts'
import { randomUUID } from 'node:crypto'
import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'
import { insertSessionReferralAttribution } from '../../../backend/test-helpers/entities/attributions.mts'
import { randomSuffix, requireTestValue } from 'vouchington-tooling/playwright'

test.describe('My Referrals', () => {
  test('shows a referred signup click and opens the referred user profile', async ({ page }) => {
    const referrer = await withCleanUser(page)
    const suffix = randomSuffix()
    const referred = requireTestValue(
      await createTestUser({ username: `pw-referred-${suffix}` }),
      'Failed to create referred user',
    )
    await insertSessionReferralAttribution(
      randomUUID(),
      referrer.id,
      `https://voucha.ai/referral-programs/${'x'.repeat(60)}`,
      referred.id,
    )

    await navigateTo(page, '/my/referrals')

    await expect(page.getByTestId('referrals-page-heading')).toBeVisible()
    await expect(page.getByTestId('referrals-page-description')).toBeVisible()
    // Referrals is a standalone page, not part of settings nav tab groups
    await expect(page.getByTestId('settings-nav-account-tab')).toBeHidden()
    await expect(page.getByTestId('referral-clicks-landing-url')).toBeVisible()

    // At 320px, a 1280px window at 400% zoom, only the table scrolls sideways.
    const viewport = requireTestValue(page.viewportSize(), 'Viewport size missing')
    await page.setViewportSize({ width: 320, height: 800 })
    const table = page.getByRole('region', { name: 'Referrals' })
    await expect(table).toBeVisible()
    await expect
      .poll(() => table.evaluate(region => region.scrollWidth - region.clientWidth))
      .toBeGreaterThan(0)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320)
    await page.setViewportSize(viewport)

    const referredUserLink = page.getByRole('link', { name: `@${referred.username}` })
    await expect(referredUserLink).toBeVisible()
    await referredUserLink.click()

    await expect(page).toHaveURL(`/user/${referred.username}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})
