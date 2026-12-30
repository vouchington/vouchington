import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { createTestUser, insertTestPost } from '../../../backend/test-helpers/index.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Locator } from '../../helpers/test.mts'

// Signed in, so each card footer also holds the save, hide and report buttons.
test.use({ storageState: AUTH_STATE })

/** The width the footer needs to stay on one line, and the width it has. */
function measureFooter(footer: Locator) {
  return footer.evaluate(element => {
    const widths = [...element.children].map(child => child.getBoundingClientRect().width)
    const gap = Number.parseFloat(getComputedStyle(element).columnGap)
    return {
      needed: widths.reduce((sum, width) => sum + width, gap * (widths.length - 1)),
      available: element.clientWidth,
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
  // Tall enough for all three cards, so the press needs no scrolling.
  const height = 1400
  let width = 600
  await page.setViewportSize({ width, height })
  const cards = page.getByTestId('post-card-root')
  // Lower cards move furthest: every footer above them can change height.
  const title = cards.last().getByRole('link', { name: suffix })
  let href = ''
  async function pressBeforeHydration() {
    try {
      await expect(cards).toHaveCount(3)
      await expect(cards.locator('time')).toHaveText([/, \d{4}$/, /, \d{4}$/, /, \d{4}$/])
      await page.evaluate(async () => {
        await document.fonts.ready
      })
      // Text widths depend on the installed fonts, so size the viewport from this page: leave each
      // footer a few pixels too narrow for one line with the server's date. The relative label is
      // shorter by more than that, so an unreserved date lets every footer drop a line.
      const footer = cards.first().getByTestId('post-card-footer')
      const measured = await measureFooter(footer)
      width = Math.round(width - measured.available + measured.needed - 4)
      await page.setViewportSize({ width, height })
      const narrowed = await measureFooter(footer)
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
  await page.mouse.up()
  await expect(page).toHaveURL(href)
})
