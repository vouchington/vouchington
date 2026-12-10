import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_USER_USERNAME } from '../../helpers/auth.mts'
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORTS,
  assertNoHorizontalScroll,
} from 'vouchington-tooling/playwright'

const MOBILE = MOBILE_VIEWPORTS['iphone-se']

const KEY_PAGES: {
  toMobileTitle: string
  toDesktopTitle: string
  path: () => string
  requiresAuth: boolean
}[] = [
  {
    toMobileTitle: 'landing: no horizontal scroll after resize to mobile',
    toDesktopTitle: 'landing: no horizontal scroll after resize to desktop',
    path: () => `/@${TEST_USER_USERNAME}`,
    requiresAuth: false,
  },
  {
    toMobileTitle: 'discussions: no horizontal scroll after resize to mobile',
    toDesktopTitle: 'discussions: no horizontal scroll after resize to desktop',
    path: () => '/discussions',
    requiresAuth: false,
  },
  {
    toMobileTitle: 'post-form: no horizontal scroll after resize to mobile',
    toDesktopTitle: 'post-form: no horizontal scroll after resize to desktop',
    path: () => '/experiences/create',
    requiresAuth: true,
  },
]

test.describe('Viewport resize stability', () => {
  test.describe('desktop → mobile', { tag: '@smoke' }, () => {
    test.describe('public pages', () => {
      for (const { toMobileTitle, path, requiresAuth } of KEY_PAGES) {
        if (requiresAuth) continue

        test(toMobileTitle, async ({ page }) => {
          await page.setViewportSize(DESKTOP_VIEWPORT)

          await navigateTo(page, path())

          await page.setViewportSize(MOBILE)
          await assertNoHorizontalScroll(page)

          await page.setViewportSize(DESKTOP_VIEWPORT)
          await assertNoHorizontalScroll(page)
        })
      }
    })

    test.describe('authenticated pages', () => {
      test.use({ storageState: AUTH_STATE })

      for (const { toMobileTitle, path, requiresAuth } of KEY_PAGES) {
        if (!requiresAuth) continue

        test(toMobileTitle, async ({ page }) => {
          await page.setViewportSize(DESKTOP_VIEWPORT)

          await navigateTo(page, path())

          await page.setViewportSize(MOBILE)
          await assertNoHorizontalScroll(page)

          await page.setViewportSize(DESKTOP_VIEWPORT)
          await assertNoHorizontalScroll(page)
        })
      }
    })
  })

  test.describe('mobile → desktop', { tag: '@smoke' }, () => {
    test.describe('public pages', () => {
      for (const { toDesktopTitle, path, requiresAuth } of KEY_PAGES) {
        if (requiresAuth) continue

        test(toDesktopTitle, async ({ page }) => {
          await page.setViewportSize(MOBILE)

          await navigateTo(page, path())

          await page.setViewportSize(DESKTOP_VIEWPORT)
          await assertNoHorizontalScroll(page)

          await page.setViewportSize(MOBILE)
          await assertNoHorizontalScroll(page)
        })
      }
    })

    test.describe('authenticated pages', () => {
      test.use({ storageState: AUTH_STATE })

      for (const { toDesktopTitle, path, requiresAuth } of KEY_PAGES) {
        if (!requiresAuth) continue

        test(toDesktopTitle, async ({ page }) => {
          await page.setViewportSize(MOBILE)

          await navigateTo(page, path())

          await page.setViewportSize(DESKTOP_VIEWPORT)
          await assertNoHorizontalScroll(page)

          await page.setViewportSize(MOBILE)
          await assertNoHorizontalScroll(page)
        })
      }
    })
  })

  test.describe('interactive drawer resize', () => {
    test('opening mobile sidebar then resizing to desktop keeps layout intact', async ({
      page,
    }) => {
      await page.setViewportSize(MOBILE)
      await navigateTo(page, '/discussions')

      const sidebarTrigger = page.getByTestId('sidebar-trigger')
      await expect(sidebarTrigger).toBeEnabled()
      await sidebarTrigger.click()
      await expect(page.getByRole('dialog')).toBeVisible()

      await page.setViewportSize(DESKTOP_VIEWPORT)
      await assertNoHorizontalScroll(page)
      await expect(page.getByTestId('sidebar-peer')).toBeVisible()
    })

    test('opening mobile aside drawer then resizing to desktop shows inline aside', async ({
      page,
    }) => {
      await page.setViewportSize(MOBILE)
      await navigateTo(page, '/discussions')

      const asideToggle = page.getByTestId('aside-toggle-button')
      await expect(asideToggle).toBeEnabled()
      await asideToggle.click()
      await expect(page.getByRole('dialog')).toBeVisible()

      await page.setViewportSize(DESKTOP_VIEWPORT)
      await assertNoHorizontalScroll(page)
      await expect(page.locator('main aside')).toBeVisible()
    })
  })
})
