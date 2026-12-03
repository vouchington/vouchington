import { navigateTo, reloadPage } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { withCleanUser } from '../../helpers/auth.mts'
import { insertTestReferralProgram } from '../../helpers/insert-test-referral-program.mts'
import { ensureSidebarOpen } from '../../helpers/layout-collapse.mts'
import { DESKTOP_VIEWPORT, MOBILE_VIEWPORTS, randomSuffix } from 'vouchington-tooling/playwright'

test.describe('My Referral Links', () => {
  test('searches for a referral program, creates a referral link, and sees it listed after reload', async ({
    page,
  }) => {
    await withCleanUser(page)
    const suffix = randomSuffix()
    const program = await insertTestReferralProgram(suffix)
    const programName = `Playwright Referral Program ${suffix}`
    const linkLabel = `My Referral ${suffix}`

    await navigateTo(page, '/my/referral-links')

    await expect(page.getByTestId('settings-page-header-title')).toContainText('Referral Links')
    await expect(page.getByTestId('settings-page-header-description')).toContainText(
      'referral links',
    )
    await expect(page.getByTestId('add-referral-link-heading')).toBeVisible()
    // Referral Links is a standalone page, not part of settings nav tab groups
    await expect(page.getByTestId('settings-nav-account-tab')).toBeHidden()

    const searchInput = page.getByTestId('topic-autocomplete-input')
    await expect(searchInput).toBeVisible()
    await expect(searchInput).toBeEnabled()
    await expect(searchInput).toHaveAccessibleName('Search referral programs')

    const topicsResponse = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/topics' &&
        new URL(response.url()).searchParams.get('q') === programName &&
        response.request().method() === 'GET' &&
        response.ok(),
    )
    await searchInput.pressSequentially(programName)
    await topicsResponse

    const programItem = page.getByTestId('topic-autocomplete-item').filter({ hasText: programName })
    await expect(programItem).toBeVisible()
    await programItem.click()

    await expect(page).toHaveURL(/\/referral-program\/.+\/referral-links$/)
    const urlInput = page.getByTestId('referral-link-form-url')
    await expect(urlInput).toBeVisible()
    await expect(urlInput).toBeEnabled()
    const labelInput = page.getByTestId('referral-link-form-label')
    await expect(labelInput).toBeVisible()
    await expect(labelInput).toBeEnabled()

    await urlInput.pressSequentially(program.url)
    await labelInput.pressSequentially(linkLabel)

    const saveButton = page.getByTestId('referral-link-form-save-link')
    await expect(saveButton).toBeEnabled()
    const saveResponse = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/v1/referral-links' &&
        response.request().method() === 'POST' &&
        response.status() === 201,
    )
    await saveButton.click()
    await saveResponse

    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Referral link saved',
    )

    // Switch back to the referral-links intent so the sidebar exposes My Referral Links
    const intentTrigger = page.getByTestId('navbar').getByTestId('intent-switcher-trigger')
    await expect(intentTrigger).toBeVisible()
    await expect(intentTrigger).toBeEnabled()
    await intentTrigger.click()
    const referralLinksIntent = page.getByTestId('intent-switcher-item-referral-links')
    await expect(referralLinksIntent).toBeVisible()
    await referralLinksIntent.click()
    await expect(page).toHaveURL(/\/feed\/referral-links$/)

    await ensureSidebarOpen(page)
    const myReferralLinksLink = page.getByTestId('sidebar-nav-my-referral-links')
    await expect(myReferralLinksLink).toBeVisible()
    await myReferralLinksLink.click()

    await expect(page).toHaveURL(/\/my\/referral-links$/)
    await expect(page.locator('main')).toContainText(linkLabel)
    await expect(page.getByTestId('referral-link-actions-edit-label')).toBeVisible()

    await reloadPage(page)
    await expect(page.locator('main')).toContainText(linkLabel)
    await expect(page.getByTestId('referral-link-actions-edit-label')).toBeVisible()
  })

  // Intentional viewport overflow checks — no interactive mutation required
  test.describe('responsive layout', { tag: '@smoke' }, () => {
    test.use({ storageState: AUTH_STATE })

    test('responsive layout on mobile', async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, '/my/referral-links')

      await expect(page.getByTestId('settings-page-header-title')).toContainText('Referral Links')

      const hasHorizontalScroll = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(hasHorizontalScroll).toBe(false)
    })

    test('resize stability from desktop to mobile', async ({ page }) => {
      await page.setViewportSize(DESKTOP_VIEWPORT)
      await navigateTo(page, '/my/referral-links')
      await expect(page.getByTestId('settings-page-header-title')).toContainText('Referral Links')

      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])

      const hasHorizontalScroll = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      )
      expect(hasHorizontalScroll).toBe(false)
    })
  })
})
