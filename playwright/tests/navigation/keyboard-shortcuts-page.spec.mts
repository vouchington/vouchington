import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT } from 'vouchington-tooling/playwright'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { syncCommittedArticles } from '../../helpers/sync-committed-articles.mts'
import { SHORT_WAIT_TIMEOUT_MS } from '../../helpers/timeouts.mts'

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  await syncCommittedArticles(['keyboard-shortcuts.md'], 'pw-shortcuts-article-')
})

test.describe('Keyboard shortcuts article', () => {
  test('page is reachable via command palette', async ({ page }) => {
    await navigateTo(page, '/')
    await page.keyboard.press('ControlOrMeta+k')

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    const input = page.getByTestId('search-input')
    await expect(input).toBeEnabled()
    await input.pressSequentially('keyboard')

    const shortcut = page.getByTestId('search-page-shortcut-article-keyboard-shortcuts')
    await expect(shortcut).toBeEnabled({ timeout: SHORT_WAIT_TIMEOUT_MS })
    await shortcut.click()

    await expect(page).toHaveURL(/\/article\/keyboard-shortcuts$/)
    const heading = page.getByTestId('post-detail-heading')
    await expect(heading).toBeVisible()
    await expect(heading).toContainText('Keyboard Shortcuts')
  })

  test('page is reachable from footer Shortcuts link', async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
    await navigateTo(page, '/')
    await ensureSidebarOpen(page)

    const link = page.getByTestId('footer-site-link-shortcuts')
    await expect(link).toBeEnabled()
    await expect(link).toHaveAttribute('href', '/article/keyboard-shortcuts')
    await link.click()

    await expect(page).toHaveURL(/\/article\/keyboard-shortcuts$/)
    const heading = page.getByTestId('post-detail-heading')
    await expect(heading).toBeVisible()
    await expect(heading).toContainText('Keyboard Shortcuts')
  })
})
