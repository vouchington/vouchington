import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Vote-backed topic tagging during article sync requires registered entity-relation handlers.
import '../../../backend/service-registrations/index.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, navigateTo } from 'vouchington-tooling/playwright'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { SHORT_WAIT_TIMEOUT_MS } from '../../helpers/timeouts.mts'
import { syncLocalArticles } from '../../../backend/services/articles/sync.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'

const ARTICLES_DIR = join(import.meta.dirname, '..', '..', '..', 'articles')

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const tempArticlesDir = await mkdtemp(join(tmpdir(), 'pw-shortcuts-article-'))
  try {
    await copyFile(
      join(ARTICLES_DIR, 'keyboard-shortcuts.md'),
      join(tempArticlesDir, 'keyboard-shortcuts.md'),
    )
    const admin = await createTestUser({ administrator: true })
    const firstSync = await syncLocalArticles(admin, tempArticlesDir)
    if (firstSync.summary.errored > 0) {
      // Concurrent worker beforeAll may create the slug first; re-sync skips existing rows.
      const retrySync = await syncLocalArticles(admin, tempArticlesDir)
      if (retrySync.summary.errored > 0) {
        throw new Error(`Keyboard shortcuts article sync failed: ${JSON.stringify(retrySync)}`)
      }
    }
  } finally {
    await rm(tempArticlesDir, { force: true, recursive: true })
  }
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
