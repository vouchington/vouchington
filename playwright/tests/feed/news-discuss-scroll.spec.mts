import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { getFeedSubFilterTab } from '../../helpers/feed-navigation.mts'

test.describe('Scroll-to-top on navigation from /feed/news', () => {
  test.use({ storageState: AUTH_STATE })

  // Validates two user-visible requirements in one flow:
  // (1) keyboard Tab + Enter navigation through the feed filter row
  //     reaches the correct route, and (2) any forward
  //     navigation to a new pathname lands the user at the top of the page.
  //
  // The Sources tab is used because it is always available on the seeded feed.
  // The popstate Back/Forward exclusion is exercised by Vitest unit tests in
  // web/components/__tests__/scroll-to-top.test.tsx, which mock the exact
  // popstate → pathname-change sequence.
  test('keyboard tab-then-enter on feed filters navigates and scrolls to top', async ({ page }) => {
    await navigateTo(page, '/feed/news')

    // Scroll down so window.scrollY > 0 where the page is tall enough.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    // Verify the page was actually scrollable — if this fails, the seeded content
    // is not taller than the viewport and the test cannot validate scroll-to-top.
    const preNavScrollY = await page.evaluate(() => window.scrollY)
    expect(preNavScrollY).toBeGreaterThan(0)

    // Tab moves focus along the filter row; Enter follows the focused link.
    await getFeedSubFilterTab(page, 'Following').focus()
    await page.keyboard.press('Tab')
    await expect(getFeedSubFilterTab(page, 'Sources')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/feed\/news\/sources/)

    const scrollY = await page.evaluate(() => window.scrollY)
    expect(scrollY).toBe(0)
  })
})
