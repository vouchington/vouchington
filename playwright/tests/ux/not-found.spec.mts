import AxeBuilder from '@axe-core/playwright'
import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'

const AXE_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
  'best-practice',
]

const MISSING_PAGE_PATH = '/this-page-definitely-does-not-exist-abc123'

test.describe('404 Not Found Page', () => {
  test('offline recovery link navigates back to the topics browser', async ({ page }) => {
    await navigateTo(page, '/offline')
    await expect(page.getByTestId('status-page-title')).toContainText(/offline/i)
    const topicsLink = page.getByTestId('status-page-topics-link')
    await expect(topicsLink).toBeEnabled()
    await topicsLink.click()
    await expect(page).toHaveURL('/topics')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Topics')
  })

  test('renders 404 page with navigation links and returns home via link', async ({ page }) => {
    const response = await page.goto(MISSING_PAGE_PATH)
    expect(response?.status()).toBe(404)

    await expect(page.getByTestId('status-page-title')).toContainText('Page not found')
    await expect(page.getByTestId('status-page-description')).toContainText(
      'may have moved or never existed',
    )

    await expect(page.getByTestId('status-page-home-link')).toHaveAttribute('href', '/')
    await expect(page.getByTestId('status-page-topics-link')).toHaveAttribute('href', '/topics')
    await expect(page.getByTestId('status-page-discussions-link')).toHaveAttribute(
      'href',
      '/discussions',
    )
    await expect(page.getByTestId('status-page-reviews-link')).toHaveAttribute('href', '/reviews')

    const homeLink = page.getByTestId('status-page-home-link')
    await expect(homeLink).toBeEnabled()
    await homeLink.click()
    await expect(page).toHaveURL('/')
    await expect(page.getByTestId('landing-hero-heading')).toBeVisible()
  })

  test('404 recovery link navigates to discussions', async ({ page }) => {
    await navigateTo(page, MISSING_PAGE_PATH)

    const discussionsLink = page.getByTestId('status-page-discussions-link')
    await expect(discussionsLink).toBeEnabled()
    await discussionsLink.click()
    await expect(page).toHaveURL('/discussions')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('404 pages expose the skip-link target with no axe region violations', async ({ page }) => {
    for (const path of [MISSING_PAGE_PATH, '/oauth/consent']) {
      await navigateTo(page, path)
      await page.addStyleTag({
        content:
          '*, ::before, ::after { transition: none !important; animation: none !important; }',
      })
      await expect(page.getByTestId('skip-to-main-link')).toHaveAttribute('href', '#main-content')
      // oxlint-disable-next-line no-mistakes/playwright-selector-priority -- verifying the skip link target id directly
      await expect(page.locator('#main-content')).toBeAttached()
      const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()
      expect(results.violations.filter(v => v.id === 'region')).toStrictEqual([])
    }
  })
})
