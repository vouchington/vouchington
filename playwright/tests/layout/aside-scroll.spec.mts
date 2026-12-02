/**
 * Tests that the right aside column is internally scrollable when content
 * exceeds viewport height. Uses a short viewport to force overflow.
 */
import { expect, test } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

// Short enough that the aside (about + dynamic discovery sections) overflows.
const SHORT_VIEWPORT = { width: 1280, height: 320 }

test.describe('Aside column scroll', { tag: '@smoke' }, () => {
  test('aside column scrolls internally when content exceeds viewport height', async ({ page }) => {
    await page.setViewportSize(SHORT_VIEWPORT)
    await navigateTo(page, '/')

    const aside = page.locator('main aside')
    await expect(aside).toBeVisible()

    // The Radix ScrollArea viewport must be scrollable when content overflows
    const viewport = aside.locator('[data-radix-scroll-area-viewport]')
    await expect(viewport).toBeVisible()

    const scrollable = await viewport.evaluate(el => ({
      canScroll: el.scrollHeight > el.clientHeight,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }))

    expect(scrollable.canScroll).toBe(true)

    const box = await viewport.boundingBox()
    expect(box).not.toBeNull()

    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2)
    await page.mouse.wheel(0, 200)

    await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  })
})
