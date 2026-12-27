import { navigateTo, waitForHydrated } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { cookieOrigin } from '../../helpers/cookie-origin.mts'
import { setFeatureFlags } from '../../helpers/feature-flags.mts'

const CHECKOUT_URL = /^https:\/\/checkout\.stripe\.test\/c\/pay\/cs_open_/

// Only Stripe's own page is a stand-in. The purchase requests reach the real API.
async function standInForStripePage(page: Page) {
  const plansUrl = new URL('/plans', cookieOrigin()).href
  await page.route('https://checkout.stripe.test/**', route =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: `<html><body><h1>Stripe Checkout</h1><a href="${plansUrl}">Back</a></body></html>`,
    }),
  )
}

async function subscribeTo(page: Page, plan: 'plus' | 'pro'): Promise<string> {
  await page
    .getByTestId(plan === 'plus' ? 'subscribe-to-plus-button' : 'subscribe-to-pro-button')
    .click()
  await expect(page).toHaveURL(CHECKOUT_URL)
  return page.url()
}

async function leaveCheckout(page: Page) {
  await page.getByRole('link', { name: 'Back' }).click()
  await expect(page).toHaveURL('/plans')
  await waitForHydrated(page)
}

test('a member who leaves checkout can return to it or choose another plan', async ({ page }) => {
  await setFeatureFlags(page, { memberships: true, membershipStripeBilling: true })
  await withCleanUser(page)
  await standInForStripePage(page)
  await navigateTo(page, '/plans')

  const plusCheckout = await subscribeTo(page, 'plus')
  await leaveCheckout(page)
  expect(await subscribeTo(page, 'plus')).toBe(plusCheckout)

  await leaveCheckout(page)
  const proCheckout = await subscribeTo(page, 'pro')
  expect(proCheckout).not.toBe(plusCheckout)

  await leaveCheckout(page)
  expect(await subscribeTo(page, 'pro')).toBe(proCheckout)
})
