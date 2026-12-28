import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

import { AUTH_STATE } from '../../helpers/auth-state.mts'

test.describe('Keyboard shortcuts — sidebar (Cmd+/)', () => {
  test('Cmd+/ toggles sidebar closed and open', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await navigateTo(page, '/')

    const sidebarPeer = page.getByTestId('sidebar-peer')
    await expect(sidebarPeer).toHaveAttribute('data-state', 'expanded')

    await page.keyboard.press('ControlOrMeta+/')
    await expect(sidebarPeer).toHaveAttribute('data-state', 'collapsed')

    await page.keyboard.press('ControlOrMeta+/')
    await expect(sidebarPeer).toHaveAttribute('data-state', 'expanded')
  })

  test('hiding the sidebar from its own button moves the focus out of it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await navigateTo(page, '/')

    await page.getByTestId('app-sidebar-trigger').press('Enter')
    await expect(page.getByTestId('sidebar-peer')).toHaveAttribute('data-state', 'collapsed')
    await expect(page.getByTestId('sidebar-trigger')).toBeFocused()

    // The hidden links come first in the page, so Shift+Tab would land on them.
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByTestId('skip-to-main-link')).toBeFocused()
  })
})

test.describe('Keyboard shortcuts — member settings (Cmd+.)', () => {
  test.use({ storageState: AUTH_STATE })

  test('Cmd+. navigates to preferences for authenticated user', async ({ page }) => {
    await navigateTo(page, '/')
    await expect(page.getByTestId('navbar-profile-menu-button')).toBeVisible()

    await page.keyboard.press('ControlOrMeta+.')
    await expect(page).toHaveURL('/my/preferences')
  })
})

test('Cmd+. leaves the preferences shortcut unhandled for guests', async ({ page }) => {
  await navigateTo(page, '/')
  await expect(page.getByTestId('navbar-signin-link')).toBeVisible()

  // The shortcut cancels the keydown before requesting navigation. A URL check alone
  // can pass while the router is still fetching the destination.
  const shortcut = await page.evaluateHandle(() => {
    const handled = new Promise<boolean>(resolve => {
      function observe(event: KeyboardEvent) {
        if (event.key !== '.' || !(event.metaKey || event.ctrlKey)) return
        window.removeEventListener('keydown', observe)
        resolve(event.defaultPrevented)
      }
      window.addEventListener('keydown', observe)
    })
    return { handled }
  })
  await page.keyboard.press('ControlOrMeta+.')
  expect(await shortcut.evaluate(({ handled }) => handled)).toBe(false)
  await expect(page).toHaveURL('/')
})

test.describe('Keyboard shortcuts — shortcuts dialog (?)', () => {
  test('? opens keyboard shortcuts dialog', async ({ page }) => {
    await navigateTo(page, '/')

    await page.keyboard.press('?')

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('keyboard-shortcuts-title')).toBeVisible()
  })

  test('dialog contains all shortcut descriptions', async ({ page }) => {
    await navigateTo(page, '/')
    await page.keyboard.press('?')

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    await expect(page.getByTestId('shortcut-item-search')).toContainText('search dialog')
    await expect(page.getByTestId('shortcut-item-sidebar')).toContainText('sidebar')
    await expect(page.getByTestId('shortcut-item-settings')).toContainText('preferences')
    await expect(page.getByTestId('shortcut-item-shortcuts-help')).toContainText('shortcuts dialog')
  })

  test('dialog contains link to /article/keyboard-shortcuts page', async ({ page }) => {
    await navigateTo(page, '/')
    await page.keyboard.press('?')

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    const link = page.getByTestId('view-all-shortcuts-link')
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', '/article/keyboard-shortcuts')
  })

  test('Escape closes shortcuts dialog', async ({ page }) => {
    await navigateTo(page, '/')
    await page.keyboard.press('?')

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  test('? does not open dialog when typing in search input', async ({ page }) => {
    await navigateTo(page, '/')

    await page.keyboard.press('ControlOrMeta+k')
    const searchDialog = page.getByRole('dialog')
    await expect(searchDialog).toBeVisible()

    // Type ? in the search input — should not open a second dialog
    const input = page.getByTestId('search-input')
    await input.pressSequentially('?')

    await page.keyboard.press('Escape')
    await expect(searchDialog).toBeHidden()

    await expect(page.getByRole('dialog')).toBeHidden()
  })
})

test.describe('Keyboard shortcuts — single keys', () => {
  test.use({ storageState: AUTH_STATE })

  test('j and k move through a list and Enter opens the item', async ({ page }) => {
    await navigateTo(page, '/topics')
    const titles = page.getByTestId('topic-card').locator('[data-shortcut-item]')

    await page.keyboard.press('j')
    await expect(titles.nth(0)).toBeFocused()
    await page.keyboard.press('j')
    await expect(titles.nth(1)).toBeFocused()
    await expect(titles.nth(1)).toBeInViewport()
    await page.keyboard.press('k')
    await expect(titles.nth(0)).toBeFocused()

    const name = (await titles.nth(0).innerText()).trim()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(name)
  })

  test('g then n goes to notifications and c opens the Write dialog', async ({ page }) => {
    await navigateTo(page, '/posts')
    await page.keyboard.press('g')
    await page.keyboard.press('n')
    await expect(page).toHaveURL('/my/notifications')

    await page.keyboard.press('c')
    await expect(page.getByRole('dialog')).toBeVisible()
  })

  test('the switch turns them off, and search leads back to it', async ({ page }) => {
    await navigateTo(page, '/posts')
    await page.keyboard.press('?')
    const toggle = page.getByTestId('single-key-shortcuts-switch')
    await toggle.press('Space')
    await expect(toggle).not.toBeChecked()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    await reloadPage(page)
    await page.keyboard.press('?')
    await page.keyboard.press('ControlOrMeta+k')
    // Only the search dialog: the question mark did nothing.
    await expect(page.getByRole('dialog')).toHaveCount(1)
    // A role query skips a help dialog hidden behind search; a test id does not.
    await expect(toggle).toHaveCount(0)
    // The search box has its own Enter handling; the buttons inside it must still respond to Enter.
    const topicsTab = page.getByTestId('search-tab-topics')
    await topicsTab.press('Enter')
    await expect(topicsTab).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('search-open-shortcuts').press('Enter')
    await expect(toggle).not.toBeChecked()
    await toggle.press('Space')
    await expect(toggle).toBeChecked()
  })
})
