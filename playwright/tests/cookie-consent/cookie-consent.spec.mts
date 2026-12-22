import { loginAsAdmin } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'

import { test, expect } from '../../helpers/test.mts'

// Next.js chunk names can also end in gtm.js.
const gtmScriptSelector = 'script[src^="https://g.voucha.ai/gtm.js?"]'

test.describe('Cookie Consent Banner', () => {
  test.beforeEach(async ({ page }) => {
    // Clear localStorage before each test so banner always shows on fresh visit
    await page.addInitScript(() => {
      localStorage.removeItem('cookie-consent')
    })
  })

  test('the last form control is clickable above the open banner', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loginAsAdmin(page)
    await navigateTo(page, '/topic-recommendations/create')
    const banner = page.getByTestId('cookie-consent-banner')
    await expect(banner).toBeVisible()
    const submit = page.getByTestId('topic-recommendation-form-submit')
    await expect(submit).toBeEnabled()
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await submit.click()
    await expect(page.getByTestId('topic-recommendation-form-topic-title')).toBeFocused()
    await expect(banner).toBeVisible()
  })

  test('banner appears on first visit with no consent stored, GTM not loaded', async ({ page }) => {
    await navigateTo(page, '/')

    const banner = page.getByTestId('cookie-consent-banner')
    await expect(banner).toBeVisible()

    await expect(page.getByTestId('cookie-consent-accept-all-button')).toBeVisible()
    await expect(page.getByTestId('cookie-consent-essential-only-button')).toBeVisible()

    // GTM script should not be injected when no consent
    const gtmScript = page.locator(gtmScriptSelector)
    await expect(gtmScript).toHaveCount(0)
  })

  test('after clicking Accept All, banner disappears and consent is stored', async ({ page }) => {
    await navigateTo(page, '/')

    const banner = page.getByTestId('cookie-consent-banner')
    await expect(banner).toBeVisible()

    await page.getByTestId('cookie-consent-accept-all-button').click()

    // Banner should disappear
    await expect(banner).toBeHidden()

    // Consent stored in localStorage
    const consent = await page.evaluate(() => localStorage.getItem('cookie-consent'))
    expect(consent).toBe('all')
  })

  test('GTM script loads after accepting all cookies', async ({ page }) => {
    await navigateTo(page, '/')

    await page.getByTestId('cookie-consent-accept-all-button').click()

    const gtmScript = page.locator(gtmScriptSelector)
    await expect(gtmScript).toHaveCount(1)
  })

  test('after clicking Essential Only, GTM stays unloaded and banner disappears', async ({
    page,
  }) => {
    await navigateTo(page, '/')

    const banner = page.getByTestId('cookie-consent-banner')
    await expect(banner).toBeVisible()

    await page.getByTestId('cookie-consent-essential-only-button').click()

    // Banner should disappear
    await expect(banner).toBeHidden()

    // Consent stored as essential
    const consent = await page.evaluate(() => localStorage.getItem('cookie-consent'))
    expect(consent).toBe('essential')

    // GTM script should NOT be injected
    const gtmScript = page.locator(gtmScriptSelector)
    await expect(gtmScript).toHaveCount(0)
  })

  test('banner does not appear when consent already set', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('cookie-consent', 'all')
    })

    await navigateTo(page, '/')

    const banner = page.getByTestId('cookie-consent-banner')
    await expect(page.getByTestId('landing-hero-heading')).toBeVisible()
    await expect(banner).toBeHidden()
  })
})
