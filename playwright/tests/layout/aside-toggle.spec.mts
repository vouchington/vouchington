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
import { expect, test, type Locator, type Page } from '../../helpers/test.mts'
import { MOBILE_VIEWPORTS, requireTestValue } from 'vouchington-tooling/playwright'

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

/** Seeded pages can be shorter than the viewport, so pad the content column to guarantee the page scrolls. */
async function scrollPageDown(page: Page): Promise<void> {
  await page.evaluate(() => {
    const spacer = document.createElement('div')
    spacer.style.height = '3000px'
    // Grow the content column, so the flex row (the aside's sticky range) gets taller too.
    document.querySelector('[data-pw="page-content-wrapper"] > div')?.append(spacer)
    window.scrollTo(0, 600)
  })
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
}

test.describe('Aside toggle button positioning', () => {
  test('toggle stays in the viewport after scrolling and still collapses the aside', async ({
    page,
  }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/discussions')

    const aside = page.locator('main aside')
    const toggle = page.getByTestId('aside-toggle-button')
    await expect(aside).toBeVisible()

    await scrollPageDown(page)

    await expect(toggle).toBeInViewport()
    await toggle.click()
    await expect(aside).toBeHidden()

    // Collapsed: still visible, in the viewport, and reachable by keyboard (the aside is inert).
    await expect(toggle).toBeInViewport()
    await toggle.focus()
    await expect(toggle).toBeFocused()
    await toggle.click()
    await expect(aside).toBeVisible()
  })

  test('aside top offset from the navbar is the same before and after scrolling', async ({
    page,
  }) => {
    await page.setViewportSize(LG_VIEWPORT)
    await navigateTo(page, '/discussions')

    // The sticky element is the aside's inner wrapper; the outer <aside> scrolls with the row.
    const aside = page.locator('main aside > div').first()
    const toggle = page.getByTestId('aside-toggle-button')
    const navbarBottom = await page
      .locator('nav')
      .first()
      .evaluate(el => el.getBoundingClientRect().bottom)
    const topGap = async (locator: Locator) =>
      requireTestValue(await locator.boundingBox(), 'Expected a layout box').y - navbarBottom

    const asideGapBefore = await topGap(aside)
    const toggleGapBefore = await topGap(toggle)

    await scrollPageDown(page)

    expect(await topGap(aside)).toBeCloseTo(asideGapBefore, 0)
    expect(await topGap(toggle)).toBeCloseTo(toggleGapBefore, 0)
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
