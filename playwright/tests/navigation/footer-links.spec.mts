import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Locator, type Page } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, MOBILE_VIEWPORTS } from '@vouchington/playwright'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'

async function openAndCloseMore(page: Page): Promise<Locator> {
  const toggle = page.getByTestId('sidebar-footer-more-toggle')
  const firstGroupLink = page.getByTestId('footer-site-link-plans')
  await toggle.click()
  await expect(firstGroupLink).toBeInViewport({ ratio: 1 })
  await expect(toggle).toBeInViewport({ ratio: 1 })

  await toggle.click()
  await expect(firstGroupLink).toBeHidden()
  return toggle
}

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
    await expect(copyrightLink).toBeHidden()
    await page.getByTestId('sidebar-footer-more-toggle').click()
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
    await expect(copyrightLink).toBeHidden()
    await page.getByTestId('sidebar-footer-more-toggle').click()
    await expect(copyrightLink).toBeEnabled()
    await copyrightLink.click()
    await expect(page).toHaveURL(/\/copyright$/)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Copyright')
  })

  test('More keeps its toggle and first group in view in a short desktop window', async ({
    page,
  }) => {
    await page.setViewportSize({ ...DESKTOP_VIEWPORT, height: 500 })
    await navigateTo(page, '/')
    await ensureSidebarOpen(page)
    const toggle = await openAndCloseMore(page)
    await expect(toggle).toBeInViewport({ ratio: 1 })
  })

  test('More keeps its toggle and first group in view on a small phone', async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
    await navigateTo(page, '/')
    await page.getByTestId('sidebar-trigger').click()
    const toggle = await openAndCloseMore(page)
    await expect(toggle).toBeInViewport({ ratio: 1 })
  })

  test('Tab moves through the footer in the order it is shown', async ({ page }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT)
    await navigateTo(page, '/')
    await ensureSidebarOpen(page)

    const toggle = page.getByTestId('sidebar-footer-more-toggle')
    await page.getByTestId('footer-site-link-privacy').focus()
    await page.keyboard.press('Tab')
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('footer-site-link-plans')).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('footer-site-link-plans')).toBeFocused()
  })
})
