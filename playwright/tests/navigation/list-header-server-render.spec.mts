import { expect, test } from '../../helpers/test.mts'
import { withCleanUser } from '../../helpers/auth.mts'

// Parsing the response runs no scripts, so nothing the server held back is swapped into place. That
// is what a slow browser can paint first, without depending on timing. The measured shift is in
// list-layout-shift.spec.mts.
test('signed-in /posts sends its header controls in place', async ({ page }) => {
  await withCleanUser(page)
  const response = await page.request.get('/posts')
  await expect(response).toBeOK()

  const sent = await page.evaluate(
    html => {
      const document = new DOMParser().parseFromString(html, 'text/html')
      const header = document.querySelector('[data-pw="post-list-top-section"]')
      return {
        viewToggle: !!header?.querySelector('[data-pw="post-view-toggle-trigger"]'),
        searchInput: !!header?.querySelector('[data-pw="list-filters-search-input"]'),
        timeRange: !!header?.querySelector('[data-pw="post-time-range-trigger"]'),
        openSidebarSection: document.querySelector(
          '[data-pw="aside-accordion-about-voucha"] [role="region"]',
        )?.className,
      }
    },
    await response.text(),
  )

  expect(sent).toMatchObject({ viewToggle: true, searchInput: true, timeRange: true })
  // An open section that animates on first paint pushes the sections under it down.
  expect(sent.openSidebarSection).toContain('animate-none')
})
