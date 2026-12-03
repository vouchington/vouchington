import { navigateTo, reloadPage } from '../../helpers/hydration.mts'

import { test, expect } from '../../helpers/test.mts'

test.describe('Signed-out caching', () => {
  test('persists signed-out view mode via localStorage across reload and navigation without setting personalization cookies', async ({
    page,
    context,
  }) => {
    await context.clearCookies()
    await navigateTo(page, '/discussions')

    const viewToggle = page.getByTestId('post-view-toggle-trigger')
    await expect(viewToggle).toBeVisible()
    await expect(viewToggle).toBeEnabled()
    await viewToggle.click()

    const compactOption = page.getByTestId('post-view-toggle-compact')
    await expect(compactOption).toBeVisible()
    await expect(compactOption).toBeEnabled()
    await compactOption.click()

    await expect(viewToggle).toHaveAccessibleName(/Compact/i)

    await reloadPage(page)
    await expect(viewToggle).toHaveAccessibleName(/Compact/i)

    const signInLink = page.getByTestId('navbar-signin-link')
    await expect(signInLink).toBeVisible()
    await expect(signInLink).toBeEnabled()
    await signInLink.click()

    await expect(page).toHaveURL(/\/login/)
    expect(await page.evaluate(() => localStorage.getItem('list-style'))).toBe('compact')

    const cookies = await context.cookies()
    const cookiesByName = new Map(cookies.map(c => [c.name, c]))
    const prefCookieNames = ['theme', 'list-style', 'feed-style']
    for (const name of prefCookieNames) {
      expect(cookiesByName.get(name)).toBeUndefined()
    }
  })
})
