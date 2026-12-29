import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS } from '../../helpers/browser-state.mts'
import { resetAnonymousBrowserStateBeforeNavigation } from '@vouchington/playwright'
import { approveEuIntake } from '../../helpers/copyright-eu-intake.mts'

test.describe('EU copyright notice with unsent text', () => {
  test('a header link asks before leaving and staying keeps the text', async ({ page }) => {
    await using cleanup = new AsyncDisposableStack()
    await approveEuIntake(cleanup)
    await resetAnonymousBrowserStateBeforeNavigation(page, PLAYWRIGHT_LOCAL_STORAGE_RESET_KEYS)
    await navigateTo(page, '/copyright/eu-notices/new')
    const work = page.getByLabel('Copyrighted work')
    await work.fill('My photograph')

    await page.getByTestId('navbar-logo').click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Keep editing' }).click()

    await expect(dialog).toHaveCount(0)
    await expect(page).toHaveURL(/\/copyright\/eu-notices\/new$/)
    await expect(work).toHaveValue('My photograph')
  })
})
