import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Vote-backed topic tagging during article sync requires registered entity-relation handlers.
import '../../../backend/service-registrations/index.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, MOBILE_VIEWPORTS, navigateTo } from 'vouchington-tooling/playwright'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { syncLocalArticles } from '../../../backend/services/articles/sync.mts'
import { createTestUser } from '../../../backend/test-helpers/index.mts'

const FOOTER_ARTICLE_FILES = ['about.md', 'terms-of-service.md', 'privacy-policy.md'] as const
const ARTICLES_DIR = join(import.meta.dirname, '..', '..', '..', 'articles')

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const tempArticlesDir = await mkdtemp(join(tmpdir(), 'pw-footer-articles-'))
  try {
    await Promise.all(
      FOOTER_ARTICLE_FILES.map(filename =>
        copyFile(join(ARTICLES_DIR, filename), join(tempArticlesDir, filename)),
      ),
    )
    const admin = await createTestUser({ administrator: true })
    const firstSync = await syncLocalArticles(admin, tempArticlesDir)
    if (firstSync.summary.errored > 0) {
      // Concurrent worker beforeAll may create the slug first; re-sync skips existing rows.
      const retrySync = await syncLocalArticles(admin, tempArticlesDir)
      if (retrySync.summary.errored > 0) {
        throw new Error(`Footer article sync failed: ${JSON.stringify(retrySync)}`)
      }
    }
  } finally {
    await rm(tempArticlesDir, { force: true, recursive: true })
  }
})

test.describe('Footer links', () => {
  test('About, Terms, Privacy, and Copyright links navigate to their pages', async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
    await navigateTo(page, '/')
    await ensureSidebarOpen(page)

    const articleLinks = [
      {
        testId: 'footer-site-link-about',
        url: /\/article\/about$/,
        heading: 'About',
      },
      {
        testId: 'footer-site-link-terms',
        url: /\/article\/terms-of-service$/,
        heading: 'Terms of Service',
      },
      {
        testId: 'footer-site-link-privacy',
        url: /\/article\/privacy-policy$/,
        heading: 'Privacy Policy',
      },
    ] as const

    for (const target of articleLinks) {
      const link = page.getByTestId(target.testId)
      await expect(link).toBeEnabled()
      await link.click()
      await expect(page).toHaveURL(target.url)
      const heading = page.getByTestId('post-detail-heading')
      await expect(heading).toBeVisible()
      await expect(heading).toContainText(target.heading)
    }

    const copyrightLink = page.getByTestId('footer-site-link-copyright')
    await expect(copyrightLink).toBeEnabled()
    await copyrightLink.click()
    await expect(page).toHaveURL(/\/copyright$/)
    const copyrightHeading = page.getByRole('heading', { level: 1 })
    await expect(copyrightHeading).toBeVisible()
    await expect(copyrightHeading).toContainText('Copyright')
  })

  test('Copyright footer link remains usable on mobile', async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
    await navigateTo(page, '/')

    const sidebarTrigger = page.getByTestId('sidebar-trigger')
    await expect(sidebarTrigger).toBeEnabled()
    await sidebarTrigger.click()

    const copyrightLink = page.getByTestId('footer-site-link-copyright')
    await expect(copyrightLink).toBeEnabled()
    await copyrightLink.click()
    await expect(page).toHaveURL(/\/copyright$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Copyright')
  })
})
