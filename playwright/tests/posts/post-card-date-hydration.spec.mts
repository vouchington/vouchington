import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Locator } from '../../helpers/test.mts'

// Signed in, so each card footer also holds the save, hide and report buttons.
test.use({ storageState: AUTH_STATE })

/** The width the card's footer needs to stay on one line, the width it has, and the card's. */
function measureFooter(card: Locator) {
  return card.getByTestId('post-card-footer').evaluate(element => {
    const widths = [...element.children].map(child => child.getBoundingClientRect().width)
    const gap = Number.parseFloat(getComputedStyle(element).columnGap)
    return {
      needed: widths.reduce((sum, width) => sum + width, gap * (widths.length - 1)),
      available: element.clientWidth,
      card: element.closest('[data-pw="post-card-root"]')!.getBoundingClientRect().width,
    }
  })
}

test('a post title click survives the switch from a date to relative time', async ({ page }) => {
  const author = requireTestValue(await createTestUser(), 'Failed to create the post author')
  const suffix = randomSuffix()
  for (const position of [1, 2, 3]) {
    await insertTestPost({
      title: `Date ${position} ${suffix}`,
      slug: `pw-card-date-${position}-${suffix}`,
      createdById: author.id,
      markdown: 'Body',
      postType: 'discussion',
    })
  }

  // Hold hydration until the reader presses the server-rendered title.
  const scripts = Promise.withResolvers<void>()
  await page.route('**/_next/static/**/*.js*', async route => {
    await scripts.promise
    await route.continue()
  })
  // One desktop viewport, tall enough for all three cards, so the press needs no scrolling.
  await page.setViewportSize({ width: 1280, height: 1400 })
  const cards = page.getByTestId('post-card-root')
  // Lower cards move furthest: every footer above them can change height.
  const title = cards.last().getByRole('link', { name: suffix })
  let href = ''
  let cardWidth = 0
  async function pressBeforeHydration() {
    try {
      await expect(cards).toHaveCount(3)
      // Streamed cards sit in a hidden container until React's inline script reveals them. Count
      // and text assertions pass there, but every width measures 0.
      await Promise.all([0, 1, 2].map(index => expect(cards.nth(index)).toBeVisible()))
      await expect(cards.locator('time')).toHaveText([/, \d{4}$/, /, \d{4}$/, /, \d{4}$/])
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      // Text widths depend on the installed fonts, so size the cards from this page: leave each
      // footer a few pixels too narrow for one line with the server's date. The relative label is
      // shorter by more than that, so an unreserved date lets every footer drop a line. The cards
      // are narrowed rather than the viewport, which could cross a breakpoint that changes the
      // page's padding. A stylesheet leaves React's server HTML untouched before hydration.
      const measured = await measureFooter(cards.first())
      cardWidth = Math.round(measured.card - measured.available + measured.needed - 4)
      await page.addStyleTag({
        content: `[data-pw="post-card-root"] { width: ${cardWidth}px }`,
      })
      const narrowed = await measureFooter(cards.first())
      expect(narrowed.needed - narrowed.available).toBeGreaterThan(0)
      expect(narrowed.needed - narrowed.available).toBeLessThan(8)

      href = requireTestValue(await title.getAttribute('href'), 'The title link has no href')
      await title.hover()
      await page.mouse.down()
    } finally {
      scripts.resolve()
    }
  }

  await Promise.all([navigateTo(page, `/user/${author.username}/posts`), pressBeforeHydration()])
  await expect(cards.locator('time')).toHaveText(['just now', 'just now', 'just now'])
  // The narrowing stylesheet outlived hydration, so the title was tested in a narrowed card.
  await expect(cards.first()).toHaveCSS('width', `${cardWidth}px`)
  await page.mouse.up()
  await expect(page).toHaveURL(href)
})
