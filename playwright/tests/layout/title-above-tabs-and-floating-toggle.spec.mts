/**
 * Page titles sit above tab navs, and the right-aside toggle floats without taking layout space.
 *
 * - Every page that renders a tab nav shows its title above the tabs.
 * - The aside toggle takes no layout height: the content column starts at the top of <main>.
 * - The aside toggle never covers the page title or the header action buttons.
 */
import { createTestUser, insertTestCommunity } from '../../../backend/test-helpers/index.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Locator } from '../../helpers/test.mts'
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORTS,
  randomSuffix,
  requireTestValue,
} from '@vouchington/playwright'

const MOBILE = MOBILE_VIEWPORTS['iphone-se']
const VIEWPORTS = [
  ['desktop', DESKTOP_VIEWPORT],
  ['mobile', MOBILE],
] as const
const CHASE_TOPIC_ID = '019c64e6-f710-74cb-b36d-130af8ff1067'

interface Box {
  x: number
  y: number
  width: number
  height: number
}

async function boxOf(locator: Locator): Promise<Box> {
  return requireTestValue(await locator.boundingBox(), 'Expected a layout box')
}

/** Bounding box of the rendered text, so a block-level heading that spans the column does not count. */
async function textBoxOf(locator: Locator): Promise<Box> {
  const box = await locator.evaluate(el => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const rect = range.getBoundingClientRect()
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  })
  return box
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/** Vertical gap from the bottom of the title to the top of the tabs; negative means overlap. */
async function gapBelow(title: Locator, tabs: Locator): Promise<number> {
  const titleBox = await boxOf(title)
  const tabsBox = await boxOf(tabs)
  return tabsBox.y - (titleBox.y + titleBox.height)
}

test.describe('Page title above tabs', () => {
  test.describe('settings', () => {
    test.use({ storageState: AUTH_STATE })

    for (const [name, viewport] of VIEWPORTS) {
      test.describe(name, () => {
        test('/my/preferences title is above the settings tabs', async ({ page }) => {
          await page.setViewportSize(viewport)
          await navigateTo(page, '/my/preferences')

          const gap = await gapBelow(
            page.getByTestId('settings-page-header-title'),
            page.getByTestId('entity-menubar-nav'),
          )
          expect(gap).toBeGreaterThanOrEqual(0)
        })
      })
    }

    test('settings page description is above the settings tabs', async ({ page }) => {
      await page.setViewportSize(DESKTOP_VIEWPORT)
      await navigateTo(page, '/my/preferences')

      const gap = await gapBelow(
        page.getByTestId('settings-page-header-description'),
        page.getByTestId('entity-menubar-nav'),
      )
      expect(gap).toBeGreaterThanOrEqual(0)
    })
  })

  test('topic detail title is above its tabs', async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
    await navigateTo(page, `/card/${CHASE_TOPIC_ID}/posts`)

    const gap = await gapBelow(
      page.getByTestId('topic-detail-header').getByRole('heading', { level: 1 }),
      page.getByTestId('entity-menubar-nav'),
    )
    expect(gap).toBeGreaterThanOrEqual(0)
  })
})

test.describe('Aside toggle floats without taking layout space', () => {
  for (const [name, viewport] of VIEWPORTS) {
    test.describe(name, () => {
      test('toggle is clear of the last community breadcrumb', async ({ page }) => {
        const suffix = randomSuffix()
        const owner = requireTestValue(
          await createTestUser({ username: `crumb-${suffix}` }),
          'Failed to create community owner',
        )
        const slug = `pw-crumb-${suffix}`
        const communityName = 'W'.repeat(80)
        await insertTestCommunity({
          createdById: owner.id,
          name: communityName,
          slug,
          visibility: 'public',
        })
        await page.setViewportSize(viewport)
        await navigateTo(page, `/communities/${slug}`)

        const last = page.getByTestId('breadcrumb-nav').getByRole('listitem').last()
        await expect(last).toHaveText(communityName)
        const toggle = await boxOf(page.getByTestId('aside-toggle-button'))
        expect(overlaps(toggle, await boxOf(last))).toBe(false)
      })

      test('content column starts at the top of main', async ({ page }) => {
        await page.setViewportSize(viewport)
        await navigateTo(page, '/discussions')

        await expect(page.getByTestId('aside-toggle-button')).toBeVisible()
        const main = page.getByRole('main')
        const mainBox = await boxOf(main)
        const mainPaddingTop = await main.evaluate(el =>
          parseFloat(window.getComputedStyle(el).paddingTop),
        )
        const contentBox = await boxOf(page.getByTestId('page-content-wrapper'))

        // A 44px toggle row would push the column down by about 50px.
        expect(contentBox.y - mainBox.y).toBeLessThanOrEqual(mainPaddingTop + 1)
      })
    })
  }

  test('toggle hangs from the top edge of the content column with a 44px target', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
    await navigateTo(page, '/discussions')

    const toggleBox = await boxOf(page.getByTestId('aside-toggle-button'))
    const contentBox = await boxOf(page.getByTestId('page-content-wrapper'))
    expect(toggleBox.y).toBeLessThanOrEqual(contentBox.y + 8)
    expect(toggleBox.height).toBeGreaterThanOrEqual(44)
    expect(toggleBox.width).toBeGreaterThanOrEqual(44)
  })
})

test.describe('Aside toggle does not cover the title or header actions', () => {
  test.use({ storageState: AUTH_STATE })

  for (const [name, viewport] of [
    ['desktop', DESKTOP_VIEWPORT],
    ['tablet', { width: 768, height: 1024 }],
    ['mobile', MOBILE],
  ] as const) {
    test.describe(name, () => {
      for (const path of ['/news', '/feed/news'] as const) {
        test.describe(path, () => {
          test('toggle is clear of the title and Add News Source', async ({ page }) => {
            await page.setViewportSize(viewport)
            await navigateTo(page, path)

            await expect(page.getByTestId('aside-toggle-button')).toBeVisible()
            await expect(page.getByTestId('add-source-button')).toBeVisible()
            const toggleBox = await boxOf(page.getByTestId('aside-toggle-button'))
            const titleBox = await textBoxOf(page.getByRole('heading', { level: 1 }).first())
            const actionBox = await boxOf(page.getByTestId('add-source-button'))

            expect(overlaps(toggleBox, titleBox)).toBe(false)
            expect(overlaps(toggleBox, actionBox)).toBe(false)
          })
        })
      }
    })
  }

  test('/my/preferences toggle is clear of the title on mobile', async ({ page }) => {
    await page.setViewportSize(MOBILE)
    await navigateTo(page, '/my/preferences')

    const toggleBox = await boxOf(page.getByTestId('aside-toggle-button'))
    const titleBox = await textBoxOf(page.getByTestId('settings-page-header-title'))
    expect(overlaps(toggleBox, titleBox)).toBe(false)
  })
})
