import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, MOBILE_VIEWPORTS } from 'vouchington-tooling/playwright'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { syncCommittedArticles } from '../../helpers/sync-committed-articles.mts'

const FOOTER_ARTICLE_FILES = ['about.md', 'terms-of-service.md', 'privacy-policy.md'] as const

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  await syncCommittedArticles(FOOTER_ARTICLE_FILES, 'pw-footer-articles-')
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
