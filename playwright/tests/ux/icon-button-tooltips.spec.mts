import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from 'vouchington-tooling/playwright'

test.describe('Icon button tooltips', () => {
  test.use({ storageState: AUTH_STATE })

  test('aside toggle button shows tooltip on hover and toggles aside column', async ({ page }) => {
    await navigateTo(page, '/news')

    const asideToggle = page.getByTestId('aside-toggle-button')
    await expect(asideToggle).toBeVisible()

    await asideToggle.hover()
    await expect(page.getByRole('tooltip', { name: /Toggle sidebar/ })).toBeVisible()

    const aside = page.locator('main aside')
    await expect(aside).toBeVisible()

    await asideToggle.click()
    await expect(aside).toBeHidden()

    await asideToggle.click()
    await expect(aside).toBeVisible()
  })
})
