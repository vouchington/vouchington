import { test, expect } from '../../helpers/test.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

const MISSING_PAGE_PATH = '/this-page-definitely-does-not-exist-abc123'

test.describe('404 Not Found Page', () => {
  test('offline recovery link navigates back to the topics browser', async ({ page }) => {
    await navigateTo(page, '/offline')
    await expect(page.getByTestId('status-page-title')).toContainText(/offline/i)
    await page.getByTestId('status-page-topics-link').click()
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

    await page.getByTestId('status-page-home-link').click()
    await expect(page).toHaveURL('/')
    await expect(page.getByTestId('landing-hero-heading')).toBeVisible()
  })

  test('404 recovery link navigates to discussions', async ({ page }) => {
    const response = await page.goto(MISSING_PAGE_PATH)
    expect(response?.status()).toBe(404)

    await page.getByTestId('status-page-discussions-link').click()
    await expect(page).toHaveURL('/discussions')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })
})
