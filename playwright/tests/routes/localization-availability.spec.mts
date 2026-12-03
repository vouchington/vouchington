import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE } from '../../helpers/auth-state.mts'
import { withCleanUser } from '../../helpers/auth.mts'

test.describe('route localization availability', () => {
  test('login renders in English without a browser error', { tag: '@smoke' }, async ({ page }) => {
    await navigateTo(page, '/login')
    await expect(page.getByTestId('localization-login-page')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  })

  test('user can switch interface language to Spanish and back to English', async ({ page }) => {
    const user = await withCleanUser(page)
    await navigateTo(page, '/my/language')

    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByTestId('settings-page-header-title')).toHaveText('Language')

    const enLocaleTrigger = page.getByLabel('Interface language')
    await expect(enLocaleTrigger).toBeEnabled()

    const patchToSpanish = page.waitForResponse(
      res => res.url().includes(`/api/v1/users/${user.id}`) && res.request().method() === 'PATCH',
    )
    await enLocaleTrigger.click()
    await page.getByRole('option', { name: 'Español' }).click()
    const esResponse = await patchToSpanish
    expect(esResponse.ok()).toBe(true)

    await reloadPage(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'es')
    await expect(page.getByTestId('settings-page-header-title')).toHaveText('Idioma')

    const esLocaleTrigger = page.getByLabel('Idioma de la interfaz')
    await expect(esLocaleTrigger).toBeEnabled()
    const patchToEnglish = page.waitForResponse(
      res => res.url().includes(`/api/v1/users/${user.id}`) && res.request().method() === 'PATCH',
    )
    await esLocaleTrigger.click()
    await page.getByRole('option', { name: 'English' }).click()
    const enResponse = await patchToEnglish
    expect(enResponse.ok()).toBe(true)

    await reloadPage(page)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByTestId('settings-page-header-title')).toHaveText('Language')
  })

  test.describe('admin', () => {
    test.use({ storageState: ADMIN_AUTH_STATE })

    test(
      'AI costs renders in English without a browser error',
      { tag: '@smoke' },
      async ({ page }) => {
        await navigateTo(page, '/admin/ai-costs')
        await expect(page.getByTestId('localization-admin-ai-costs-page')).toBeVisible()
        await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      },
    )

    test(
      'growth dashboard renders in English without a browser error',
      { tag: '@smoke' },
      async ({ page }) => {
        await navigateTo(page, '/growth')
        await expect(page.getByTestId('localization-growth-dashboard')).toBeVisible()
        await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      },
    )
  })
})
