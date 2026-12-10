import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_USER_USERNAME } from '../../helpers/auth.mts'
import {
  MOBILE_VIEWPORTS,
  assertNoHorizontalScroll,
  requireTestValue,
} from 'vouchington-tooling/playwright'

// Seeded card topic from playwright-test-data.mts
const CARD_TOPIC = {
  id: '019c64e6-f710-74cb-b36d-130af8ff1067',
  slug: 'card',
}

test.describe('Mobile responsiveness', () => {
  test.describe('P0 Landing page', { tag: '@smoke' }, () => {
    for (const [viewportName, viewport] of Object.entries(MOBILE_VIEWPORTS)) {
      test.describe(viewportName, () => {
        test('no horizontal scroll', async ({ page }) => {
          await page.setViewportSize(viewport)
          await navigateTo(page, `/@${TEST_USER_USERNAME}`)

          await expect(page.getByTestId('landing-page-title')).toBeVisible()
          await assertNoHorizontalScroll(page)
        })
      })
    }

    test('touch targets meet 44px minimum at 375px', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, `/@${TEST_USER_USERNAME}`)

      // Check landing page CTA links only (profile links, referral cards, topic group entries).
      // Scoped to [data-item-id] to exclude inline markdown text links and icon utility buttons
      // which are not CTA cards and may intentionally be smaller than 44px.
      const ctaLinks = page.locator('a[data-item-id]:visible')
      await expect(
        ctaLinks,
        'Expected at least one visible CTA link on landing page',
      ).not.toHaveCount(0)
      const linkDimensions = await ctaLinks.evaluateAll(elements =>
        elements.map(el => {
          const { height, width } = el.getBoundingClientRect()
          return { height, width, text: el.textContent?.trim() || el.outerHTML.slice(0, 60) }
        }),
      )
      for (const [i, { height, width, text }] of linkDimensions.entries()) {
        expect(
          height,
          `Link "${text}" at index ${i} height should be >= 44px`,
        ).toBeGreaterThanOrEqual(44)
        expect(
          width,
          `Link "${text}" at index ${i} width should be >= 44px`,
        ).toBeGreaterThanOrEqual(44)
      }
    })

    test('slug variant renders correctly at 375px', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, `/@${TEST_USER_USERNAME}/bonus`)

      await expect(page.getByTestId('landing-page-title')).toContainText('Bonus page')
      await assertNoHorizontalScroll(page)
    })
  })

  test.describe('P1 Topic detail page', () => {
    for (const viewport of [
      { name: 'iphone-se', ...MOBILE_VIEWPORTS['iphone-se'] },
      { name: 'smallest', ...MOBILE_VIEWPORTS.smallest },
    ]) {
      test.describe(viewport.name, () => {
        test('card topic fits viewport and switches tabs', async ({ page }) => {
          await page.setViewportSize({ width: viewport.width, height: viewport.height })
          await navigateTo(page, `/${CARD_TOPIC.slug}/${CARD_TOPIC.id}/discussions`)

          await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
          await assertNoHorizontalScroll(page)

          const aside = page.locator('aside')
          await expect(aside).toHaveCount(1)
          await expect(aside).toBeHidden()

          const menubar = page.getByTestId('entity-menubar-nav')
          await expect(menubar, 'Expected topic menubar navigation to be rendered').toBeVisible()
          const menubarBox = requireTestValue(
            await menubar.boundingBox(),
            'Expected topic menubar bounding box',
          )
          expect(menubarBox.x).toBeGreaterThanOrEqual(0)
          expect(menubarBox.x + menubarBox.width).toBeLessThanOrEqual(viewport.width + 1)

          await page.getByTestId('topic-detail-tab-reviews').click()
          await expect(page).toHaveURL(/\/card\/[^/]+\/reviews/)
          await assertNoHorizontalScroll(page)
        })
      })
    }
  })

  test.describe('P2 Post form page', { tag: '@smoke' }, () => {
    test.use({ storageState: AUTH_STATE })

    test('no horizontal scroll at iphone-se on /experiences/create', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, '/experiences/create')

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await assertNoHorizontalScroll(page)
    })

    test('no horizontal scroll at smallest on /experiences/create', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS.smallest)
      await navigateTo(page, '/experiences/create')

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await assertNoHorizontalScroll(page)
    })
  })

  test.describe('P3 News feed page', { tag: '@smoke' }, () => {
    test('no horizontal scroll at iphone-se on /discussions', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, '/discussions')

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await assertNoHorizontalScroll(page)
    })
  })

  test.describe('P4 Search palette', () => {
    test('dialog within viewport bounds and navigates to shortcut at iphone-se', async ({
      page,
    }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, '/')

      await page.keyboard.press('ControlOrMeta+k')

      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()

      const dialogBox = requireTestValue(
        await dialog.boundingBox(),
        'Expected search dialog bounding box',
      )
      expect(dialogBox.x, 'Dialog must not overflow left').toBeGreaterThanOrEqual(0)
      expect(dialogBox.x + dialogBox.width, 'Dialog must not overflow right').toBeLessThanOrEqual(
        MOBILE_VIEWPORTS['iphone-se'].width + 1,
      )

      const input = page.getByTestId('search-input')
      await expect(input).toBeEnabled()
      await input.pressSequentially('Sources')

      const sourcesShortcut = page.getByTestId('search-page-shortcut-sources')
      await expect(sourcesShortcut).toBeEnabled()
      await sourcesShortcut.click()

      await expect(page).toHaveURL(/\/sources$/)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })
  })

  test.describe('P5 Settings page', { tag: '@smoke' }, () => {
    test.use({ storageState: AUTH_STATE })

    test('no horizontal scroll at iphone-se on /my/preferences', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, '/my/preferences')

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await assertNoHorizontalScroll(page)
    })
  })

  test.describe('P6 Post list page', { tag: '@smoke' }, () => {
    test('no horizontal scroll at smallest on /discussions', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS.smallest)
      await navigateTo(page, '/discussions')

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await assertNoHorizontalScroll(page)
    })
  })
})
