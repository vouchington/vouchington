/**
 * Left and right margins follow docs/overview/architecture/web/DESIGN-SYSTEM.md#margins:
 * the page edge, the aside gap and the inside of a dialog are all 16px.
 */
import { requireTestValue } from '@vouchington/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Locator, type Page } from '../../helpers/test.mts'

const MARGIN_PX = 16
const edges = async (locator: Locator) => {
  const box = requireTestValue(await locator.boundingBox(), 'Expected a layout box')
  return { left: box.x, right: box.x + box.width }
}

/** The margins a reader sees: left of the content, between content and aside, right of the aside. */
async function readPageMargins(page: Page) {
  const main = await edges(page.getByRole('main'))
  const wrapper = page.getByTestId('page-content-wrapper')
  const content = await edges(wrapper.locator(':scope > div'))
  const aside = await edges(wrapper.locator(':scope > aside'))
  const logo = await edges(page.getByTestId('navbar-logo'))
  return {
    left: content.left - main.left,
    gap: aside.left - content.right,
    right: main.right - aside.right,
    logo: logo.left - main.left,
  }
}

test.describe('Margins', () => {
  test('page edges and the aside gap are all 16px until the maximum width', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await navigateTo(page, '/news')

    // 1700px leaves room for a scrollbar below the 1728px at which the column stops growing.
    for (const width of [1024, 1280, 1512, 1700]) {
      await page.setViewportSize({ width, height: 900 })
      // Poll: the sidebar and aside may still be settling after the resize.
      await expect
        .poll(
          async () =>
            Object.values(await readPageMargins(page)).every(
              margin => Math.abs(margin - MARGIN_PX) < 1,
            ),
          { message: `every margin should be ${MARGIN_PX}px in a ${width}px window` },
        )
        .toBe(true)
    }
  })

  test('left and right page margins stay equal past the maximum width', async ({ page }) => {
    await page.setViewportSize({ width: 2200, height: 900 })
    await navigateTo(page, '/news')

    const margins = await readPageMargins(page)
    expect(margins.left).toBeGreaterThan(MARGIN_PX)
    expect(margins.right).toBeCloseTo(margins.left, 0)
    expect(margins.gap).toBeCloseTo(MARGIN_PX, 0)
  })

  test('a page without an aside lines up with the navbar in a wide window', async ({ page }) => {
    await page.setViewportSize({ width: 2200, height: 900 })
    await navigateTo(page, '/copyright')

    const heading = await edges(page.getByRole('main').getByRole('heading', { level: 1 }))
    const logo = await edges(page.getByTestId('navbar-logo'))
    expect(heading.left).toBeCloseTo(logo.left, 0)
  })

  test.describe('signed in', () => {
    test.use({ storageState: AUTH_STATE })

    test('settings are centered, with the same space on both sides', async ({ page }) => {
      await page.setViewportSize({ width: 1760, height: 900 })
      await navigateTo(page, '/my/preferences')

      const shell = await edges(page.getByTestId('my-page-shell'))
      // The space is measured inside the column the shell sits in, beside any aside.
      const column = await edges(page.getByTestId('my-page-shell').locator('..'))
      expect(shell.left - column.left).toBeGreaterThan(MARGIN_PX)
      expect(shell.left - column.left).toBeCloseTo(column.right - shell.right, 0)
    })
  })

  test('article text in the news dialog lines up with its title and is not cut off', async ({
    page,
  }) => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await navigateTo(page, '/news')
      await page.getByTestId('news-item-show-more-link').first().click()

      const dialog = page.getByTestId('rss-feed-item-modal')
      const body = dialog.getByTestId('rss-article-content')
      await expect(body).toBeVisible()
      // The dialog zooms in, which scales every box until the animation ends.
      await dialog.evaluate(element =>
        Promise.all(element.getAnimations().map(animation => animation.finished)),
      )

      const outer = await edges(dialog)
      const title = await edges(dialog.getByTestId('rss-feed-item-modal-title'))
      // A line that cannot wrap scrolls in its own box. It used to widen all of the text instead.
      await body.evaluate(element => {
        const line = document.createElement('pre')
        line.style.overflowX = 'auto'
        line.textContent = 'x'.repeat(600)
        element.append(line)
      })
      const text = await edges(body)
      expect(text.left).toBeCloseTo(title.left, 0)
      // The dialog has a 1px border.
      expect(Math.abs(text.left - outer.left - MARGIN_PX)).toBeLessThanOrEqual(1)
      expect(text.left - outer.left).toBeCloseTo(outer.right - text.right, 0)
    }
  })

  test('the sidebar footer text and divider line up with the navigation', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await navigateTo(page, '/news')
    await page.getByTestId('sidebar-footer-more-toggle').click()

    const footer = page.getByTestId('sidebar-site-footer')
    const outer = await edges(footer)
    const divider = await edges(footer.getByRole('separator'))
    expect(divider.left - outer.left).toBeCloseTo(MARGIN_PX, 0)
    expect(outer.right - divider.right).toBeCloseTo(MARGIN_PX, 0)
    const textLeft = await footer
      .getByRole('link')
      .first()
      .evaluate(link => {
        const range = document.createRange()
        range.selectNodeContents(link)
        return range.getBoundingClientRect().left
      })
    expect(textLeft).toBeCloseTo(divider.left, 0)
  })
})
