/* eslint-disable playwright/valid-title -- String.raw template literals in test titles (for backslash display) are valid; playwright/valid-title only accepts string literals but the formatter enforces String.raw here */
/**
 * Tests for the right-aside toggle functionality.
 *
 * Covers:
 * - Cmd/Ctrl+\ keyboard shortcut hides and shows the desktop aside column
 * - Toggle button click hides/shows aside on desktop
 * - Toggle button click opens Sheet drawer on mobile
 * - Close (X) button works in the Sheet drawer
 */
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { MOBILE_VIEWPORTS } from 'vouchington-tooling/playwright'

const MOBILE = MOBILE_VIEWPORTS['iphone-se']
const LG_VIEWPORT = { width: 1024, height: 768 }

test.describe('Aside toggle — desktop', () => {
  test(String.raw`Cmd+\ shows the aside column again after hiding`, async ({ page }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/discussions')

    const aside = page.locator('main aside')
    await expect(aside).toBeVisible()

    await page.keyboard.press('ControlOrMeta+\\')
    await expect(aside).toBeHidden()

    await page.keyboard.press('ControlOrMeta+\\')
    await expect(aside).toBeVisible()
  })

  test('toggle button click shows the aside column again on desktop', async ({ page }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/discussions')

    const aside = page.locator('main aside')

    await page.getByTestId('aside-toggle-button').click()
    await expect(aside).toBeHidden()

    await page.getByTestId('aside-toggle-button').click()
    await expect(aside).toBeVisible()
  })
})

test.describe('Aside toggle button positioning', () => {
  test('toggle button sticky offset aligns with aside column top', async ({ page }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/discussions')

    const aside = page.locator('main aside')
    await expect(aside).toBeVisible()

    // The toggle floats in a zero-height wrapper that is sticky at top-14 (56px), matching the
    // aside column offset, so it takes no layout space.
    // DOM: button → div.absolute → div.mx-auto.max-w-[1200px] → div.sticky.top-14.h-0
    const toggleWrapper = page.getByLabel('Toggle page sidebar', { exact: true }).locator('..')
    const wrapperClass = await toggleWrapper.evaluate(
      el => el.parentElement?.parentElement?.className ?? '',
    )
    expect(wrapperClass).toContain('top-14')
    expect(wrapperClass).toContain('h-0')
    expect(wrapperClass).not.toContain('top-12')
  })
})

test.describe('Aside toggle — mobile', () => {
  test('toggle button opens Sheet drawer on mobile for non-infinite-scroll page', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE)
    await navigateTo(page, '/plans')

    await page.getByTestId('aside-toggle-button').click()

    const drawer = page.getByRole('dialog')
    await expect(drawer).toBeVisible()
  })

  test(
    String.raw`Cmd+\ opens Sheet drawer on mobile for non-infinite-scroll page`,
    async ({ page }) => {
      await page.setViewportSize(MOBILE)
      await navigateTo(page, '/plans')

      await page.keyboard.press('ControlOrMeta+\\')

      const drawer = page.getByRole('dialog')
      await expect(drawer).toBeVisible()
    },
  )

  test('close (X) button closes the Sheet drawer', async ({ page }) => {
    await page.setViewportSize(MOBILE)
    await navigateTo(page, '/discussions')

    await page.getByTestId('aside-toggle-button').click()

    const drawer = page.getByRole('dialog')
    await expect(drawer).toBeVisible()

    // The Sheet's built-in close button
    await page.getByTestId('sheet-close-button').click()

    await expect(drawer).toBeHidden()
  })

  test('pressing Escape closes the Sheet drawer on mobile', async ({ page }) => {
    await page.setViewportSize(MOBILE)
    await navigateTo(page, '/discussions')

    await page.getByTestId('aside-toggle-button').click()

    const drawer = page.getByRole('dialog')
    await expect(drawer).toBeVisible()

    // The Sheet overlay (z-50) covers the toggle button (z-20) when open,
    // so Escape is the keyboard mechanism to close the drawer.
    await page.keyboard.press('Escape')

    await expect(drawer).toBeHidden()
  })
})
