import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { MOBILE_VIEWPORTS, randomSuffix } from '@vouchington/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { SHORT_WAIT_TIMEOUT_MS } from '../../helpers/timeouts.mts'

test.describe('My Profile', () => {
  test.use({
    allowErrorToasts: 'One test asserts the blocked-domain error toast',
  })
  test.use({ storageState: AUTH_STATE })

  test('displays page heading', async ({ page }) => {
    await navigateTo(page, '/my/profile')

    await expect(page.getByRole('heading', { level: 1 })).toContainText('Profile')
  })

  test('unauthenticated user is redirected to login', async ({ page }) => {
    await page.context().clearCookies()
    await navigateTo(page, '/my/profile')
    await expect(page).toHaveURL('/login?next=%2Fmy%2Fprofile')
  })

  test('shows error toast when profile markdown contains a blocked domain', async ({ page }) => {
    await navigateTo(page, '/my/profile')

    const textarea = page.locator('textarea#markdown')
    await textarea.fill('')
    await textarea.pressSequentially('Check out https://blocked-site.com for more info.')

    await page.getByTestId('profile-save-button').click()

    await expect(page.locator('[data-sonner-toast][data-type="error"]')).toBeVisible({
      timeout: SHORT_WAIT_TIMEOUT_MS,
    })
  })

  test('adds a profile link and edits its label', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/profile')

    await page.getByTestId('profile-links-add-link').click()
    await expect(page.getByTestId('profile-link-form-cancel')).toBeVisible()
    await page
      .getByLabel('URL', { exact: true })
      .pressSequentially(`https://www.python.org/pw-${randomSuffix()}`)
    await page.getByTestId('profile-link-form-submit').click()

    await expect(page.getByTestId('profile-link-row-move-up')).toBeAttached()
    await expect(page.getByTestId('profile-link-row-move-down')).toBeAttached()
    await expect(page.getByTestId('profile-link-row-delete')).toBeVisible()
    await page.getByTestId('profile-link-row-edit').click()
    const label = page.getByLabel('Label (optional)', { exact: true })
    await expect(label).toBeEnabled()
    await label.pressSequentially('My edited label')
    await page.getByTestId('profile-link-form-submit').click()

    await expect(page.getByText('My edited label', { exact: true })).toBeVisible()
    await expect(page.getByTestId('profile-link-form-submit')).toBeHidden()
  })

  test.describe('in Spanish on a phone', () => {
    test.use({ locale: 'es', viewport: MOBILE_VIEWPORTS['iphone-se'] })

    test('explains a bad handle, then links the public profile to the right one', async ({
      page,
    }) => {
      const user = await withCleanUser(page)
      await navigateTo(page, '/my/profile')
      await page.getByTestId('profile-links-add-link').click()
      await page.getByRole('combobox', { name: 'Tipo de enlace' }).click()
      await page.getByRole('option', { name: 'Instagram' }).click()
      const handle = page.getByLabel('Identificador / Nombre de usuario')
      await handle.fill('instagram.com/ana.gomez')
      await page.getByTestId('profile-link-form-submit').click()
      await expect(page.getByText('Escribe solo el nombre de usuario.')).toBeVisible()

      await handle.fill('@ana.gomez')
      await page.getByTestId('profile-link-form-submit').click()
      await expect(page.getByText('@ana.gomez', { exact: true })).toBeVisible()

      await page.getByTestId('navbar-profile-menu-button').click()
      await page.getByTestId('profile-menu-current-user').click()
      await expect(page).toHaveURL(`/user/${user.username}`)
      await expect(page.getByTestId('profile-link-badge')).toHaveAttribute(
        'href',
        'https://instagram.com/ana.gomez',
      )
    })
  })
})
