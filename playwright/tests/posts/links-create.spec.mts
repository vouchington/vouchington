import { navigateTo } from '../../helpers/hydration.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { test, expect } from '../../helpers/test.mts'

test.describe('Submit a Link page', () => {
  test.use({ storageState: AUTH_STATE })

  test('renders the submit link form', async ({ page }) => {
    await navigateTo(page, '/links/create')
    await expect(page.getByTestId('submit-link-form')).toBeVisible()
    await expect(page.getByTestId('submit-link-url-input')).toBeVisible()
    await expect(page.getByTestId('submit-link-title-input')).toBeVisible()
    await expect(page.getByTestId('submit-link-button')).toBeVisible()
  })

  test('shows error when submission fails', async ({ page }) => {
    await navigateTo(page, '/links/create')
    await page.route('**/api/v1/posts', async route => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 422, json: { message: 'Invalid URL' } })
      } else {
        await route.continue()
      }
    })
    await page
      .getByTestId('submit-link-url-input')
      .pressSequentially('https://example.com/test-link')
    await page.getByTestId('submit-link-button').click()
    await expect(page.getByTestId('submit-link-error')).toBeVisible()
  })

  test('stays locked after a success until the new page opens', async ({ page }) => {
    await navigateTo(page, '/links/create')
    let posts = 0
    // The creation is mocked because a real link post needs a crawl of an outside page.
    await page.route('**/api/v1/posts', async route => {
      if (route.request().method() !== 'POST') return route.continue()
      posts += 1
      await route.fulfill({
        status: 201,
        json: { post: { id: crypto.randomUUID(), post_type: 'link', slug: 'pw-locked-link' } },
      })
    })
    // Hold the next page, as a slow server would.
    await page.route('**/link/pw-locked-link*', () => {})
    await page.getByTestId('submit-link-url-input').fill('https://example.com/locked-link')
    await expect(page.getByTestId('submit-link-button')).toBeEnabled()
    const nextPage = page.waitForRequest('**/link/pw-locked-link*')
    await page.getByTestId('submit-link-button').click()
    await nextPage

    await expect(page.getByTestId('submit-link-button')).toBeDisabled()
    expect(posts).toBe(1)
  })
})
