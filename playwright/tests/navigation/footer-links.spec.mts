import { test, expect } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, MOBILE_VIEWPORTS, navigateTo } from 'vouchington-tooling/playwright'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'

test.describe('Footer links', () => {
  test('About, Terms, Privacy, and Copyright links navigate to their pages', async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
    await navigateTo(page, '/')
    await ensureSidebarOpen(page)

    const links = [
      { testId: 'footer-site-link-about', url: /\/article\/about$/, heading: 'About' },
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
      { testId: 'footer-site-link-copyright', url: /\/copyright$/, heading: 'Copyright' },
    ] as const

    for (const target of links) {
      await page.getByTestId(target.testId).click()
      await expect(page).toHaveURL(target.url)
      const h1 = page.getByRole('heading', { level: 1 })
      await expect(h1).toBeVisible()
      await expect(h1).toContainText(target.heading)
    }
  })

  test('Copyright footer link remains usable on mobile', async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
    await navigateTo(page, '/')

    await page.getByTestId('sidebar-trigger').click()

    const copyrightLink = page.getByTestId('footer-site-link-copyright')
    await expect(copyrightLink).toBeVisible()
    await copyrightLink.click()
    await expect(page).toHaveURL(/\/copyright$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})
