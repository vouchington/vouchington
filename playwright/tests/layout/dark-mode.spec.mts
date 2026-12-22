import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { DESKTOP_VIEWPORT } from 'vouchington-tooling/playwright'

// Computed body backgrounds for the light and dark palettes in globals.css.
const lightBackground = 'rgb(246, 247, 249)'
const darkBackground = 'rgb(9, 9, 12)'

test.describe('Dark mode - no hardcoded colors', () => {
  test('theme preference switches between light and dark and holds across navigation', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.setViewportSize(DESKTOP_VIEWPORT)
    await withCleanUser(page)
    await page.context().clearCookies({ name: 'theme' })
    await page.context().clearCookies({ name: 'list-style' })
    // Seed a neutral initial theme before first load without overwriting a test-chosen theme on reload.
    await page.addInitScript(() => {
      if (!localStorage.getItem('theme')) {
        localStorage.setItem('theme', 'system')
      }
    })

    await navigateTo(page, '/my/preferences')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Display')

    const body = page.locator('body')
    await expect(body).toHaveCSS('background-color', darkBackground)
    const themeSelect = page.getByTestId('preferences-theme-trigger')
    await expect(themeSelect).toBeEnabled()
    await themeSelect.press(' ')
    await page.getByTestId('preferences-theme-option-light').click()
    await expect(body).toHaveCSS('background-color', lightBackground)

    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(body).toHaveCSS('background-color', lightBackground)

    await page.emulateMedia({ colorScheme: 'light' })
    await expect(themeSelect).toBeEnabled()
    await themeSelect.press(' ')
    await page.getByTestId('preferences-theme-option-dark').click()
    await expect(body).toHaveCSS('background-color', darkBackground)

    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(body).toHaveCSS('background-color', darkBackground)

    await page.getByTestId('navbar').getByTestId('intent-switcher-trigger').click()
    await page.getByTestId('intent-switcher-item-posts').click()
    await expect(page).toHaveURL('/feed/posts')
    await ensureSidebarOpen(page)
    await page.locator('[data-sidebar="sidebar"]').getByTestId('sidebar-nav-discussions').click()
    await expect(page).toHaveURL('/discussions')
    await expect(body).toHaveCSS('background-color', darkBackground)

    // No elements should have bg-white class visible in the main content
    const bgWhiteCount = await page.evaluate(() => {
      const elements = document.querySelectorAll('.bg-white')
      return [...elements].filter(el => {
        const rect = el.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }).length
    })
    expect(bgWhiteCount, 'No visible elements should use bg-white in dark mode').toBe(0)

    // Cards in aside should use semantic bg-card, not bg-white
    const asideCards = page.locator('main aside .rounded-md')
    await expect(asideCards.first()).toBeVisible()
    const cardCount = await asideCards.count()
    expect(cardCount).toBeGreaterThan(0)

    const bgColors = await asideCards.evaluateAll(els =>
      els.map(el => window.getComputedStyle(el).backgroundColor),
    )
    for (const [i, bgColor] of bgColors.entries()) {
      // In dark mode, bg-card should NOT be white (rgb(255, 255, 255))
      expect(bgColor, `Card ${i} should not have white background in dark mode`).not.toBe(
        'rgb(255, 255, 255)',
      )
    }
  })

  test('system theme follows the OS and restores both backgrounds after hydration', async ({
    page,
  }) => {
    await withCleanUser(page)
    await page.emulateMedia({ colorScheme: 'light' })
    await navigateTo(page, '/my/preferences')
    const themeSelect = page.getByTestId('preferences-theme-trigger')
    await expect(themeSelect).toBeEnabled()
    await themeSelect.press(' ')
    await page.getByRole('option', { name: 'System' }).click()

    const body = page.locator('body')
    await expect(body).toHaveCSS('background-color', lightBackground)
    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(themeSelect).toContainText('System')
    await expect(body).toHaveCSS('background-color', lightBackground)

    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(body).toHaveCSS('background-color', darkBackground)
    await reloadPage(page)
    await waitForBelowFoldHydration(page)
    await expect(themeSelect).toContainText('System')
    await expect(body).toHaveCSS('background-color', darkBackground)
  })
})
