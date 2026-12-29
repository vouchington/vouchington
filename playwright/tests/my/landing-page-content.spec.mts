import { navigateTo } from '../../helpers/hydration.mts'
import { test, expect, type Page } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_USER_USERNAME, withCleanUser } from '../../helpers/auth.mts'

import {
  createTestLandingPage,
  createTestLandingPageProfileLinkItem,
} from '../../../backend/test-helpers/index.mts'

// Seeded test user ID (tests@voucha.ai)
const TEST_USER_ID = '019f0000-0000-7000-8000-000000000000'

test.describe('Landing page content editing', () => {
  test.use({ storageState: AUTH_STATE })

  test('item actions pause until the submitted links are saved', async ({ page }) => {
    const { slug, landingPageId } = await createTestLandingPage(TEST_USER_ID, 'Trip links')
    await navigateTo(page, `/my/landing-page/${slug}`)
    for (const label of ['Flights', 'Hotels']) {
      await page.getByTestId('landing-page-add-link-label').fill(label)
      await page.getByTestId('landing-page-add-link-url').fill(`https://example.com/${label}`)
      await page.getByTestId('landing-page-add-item-button').click()
    }

    const gate = Promise.withResolvers<void>()
    await page.route(`**/api/v1/my/landing-pages/${landingPageId}/items`, async route => {
      await gate.promise
      await route.continue()
    })
    const remove = page.getByTestId('draft-items-list-remove').first()
    const moveDown = page.getByTestId('draft-items-list-move-item-down').first()
    await expect(moveDown).toBeEnabled()
    await page.getByTestId('landing-page-save-content').click()
    try {
      await expect(remove).toBeDisabled()
      await expect(moveDown).toBeDisabled()
    } finally {
      gate.resolve()
    }
    await expect(page.getByText('Landing page content saved')).toBeVisible()
    await expect(moveDown).toBeEnabled()
    await remove.click()
    await expect(page.getByText('Flights')).toHaveCount(0)
    await expect(page.getByText('Unsaved changes')).toBeVisible()
  })

  test('page details lock while they save and keep what was typed', async ({ page }) => {
    const { slug, landingPageId } = await createTestLandingPage(TEST_USER_ID, 'Locked details')
    await navigateTo(page, `/my/landing-page/${slug}`)
    const title = page.getByLabel('Title', { exact: true })
    const subtitle = page.getByLabel('Subtitle', { exact: true })
    await expect(subtitle).toBeEnabled()
    await subtitle.pressSequentially('Typed before saving')

    const endpoint = `**/api/v1/my/landing-pages/${landingPageId}`
    const release = Promise.withResolvers<void>()
    await page.route(
      endpoint,
      async route => {
        await release.promise
        await route.continue()
      },
      { times: 1 },
    )
    const saving = page.waitForRequest(endpoint)
    try {
      await page.getByTestId('page-forms-save-page-details').click()
      await saving
      await expect(title).toBeDisabled()
      await expect(subtitle).toBeDisabled()
    } finally {
      release.resolve()
    }
    await expect(subtitle).toBeEnabled()
    await expect(subtitle).toHaveValue('Typed before saving')
  })

  test('warns before leaving unsaved items after a slug change', async ({ page }) => {
    const { slug } = await createTestLandingPage(TEST_USER_ID, 'Unsaved links')
    await navigateTo(page, `/my/landing-page/${slug}`)
    await page.getByTestId('landing-page-add-link-label').fill('Draft link')
    await page.getByTestId('landing-page-add-link-url').fill('https://example.com/draft')
    await page.getByTestId('landing-page-add-item-button').click()
    const renamed = `edit-${slug.slice(-12)}`
    await page.getByLabel('Slug', { exact: true }).fill(renamed)
    await page.getByTestId('page-forms-save-page-details').click()
    await expect(page).toHaveURL(`/my/landing-page/${renamed}`)
    await expect(page.getByText('Unsaved changes')).toBeVisible()
    const back = page.getByTestId('landing-page-editor-back')
    await back.click()
    await page.getByRole('button', { name: 'Keep editing' }).click()
    await expect(page.getByText('Draft link')).toBeVisible()
    await back.click()
    await page.getByRole('button', { name: 'Leave', exact: true }).click()
    await expect(page).toHaveURL('/my/landing-pages')
  })

  test('can add a free-form link and see it on the public page', async ({ page }) => {
    const { slug, landingPageId } = await createTestLandingPage(TEST_USER_ID, 'Link Test Page')
    // seed a profile link item too (to verify curated items still work alongside free-form links)
    await createTestLandingPageProfileLinkItem(TEST_USER_ID, landingPageId)

    await navigateTo(page, `/my/landing-page/${slug}`)

    await expect(page.getByTestId('landing-page-editor')).toBeVisible()

    // Default add type is 'link'; fill in label + URL
    await expect(page.getByTestId('landing-page-add-link-label')).toBeVisible()
    await page.getByTestId('landing-page-add-link-label').pressSequentially('My Website')
    await page
      .getByTestId('landing-page-add-link-url')
      .pressSequentially('https://example.com/test')

    await page.getByTestId('landing-page-add-item-button').click()

    await expect(page.getByText('My Website')).toBeVisible()
    await expect(page.getByTestId('draft-items-list-move-item-up').first()).toBeAttached()
    await expect(page.getByTestId('draft-items-list-move-item-down').first()).toBeAttached()
    await expect(page.getByTestId('draft-items-list-remove').first()).toBeVisible()
    await expect(page.getByTestId('page-forms-make-default')).toBeVisible()
    await expect(page.getByTestId('page-forms-delete')).toBeVisible()
    await expect(page.getByTestId('page-forms-save-page-details')).toBeVisible()

    // Save the content. Wait for the success toast before navigating away — otherwise the
    // full-page navigation aborts the in-flight PUT (or the force-dynamic public page fetches
    // before the write commits), leaving the link absent on the public page.
    await page.getByTestId('landing-page-save-content').click()
    await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
      'Landing page content saved',
    )

    // Open the public page via the editor's Preview link and verify the link is rendered
    const publicPagePromise = page.context().waitForEvent('page')
    await page.getByTestId('landing-page-editor-preview').click()
    const publicPage = await publicPagePromise
    await publicPage.waitForLoadState('load')
    await expect(publicPage).toHaveURL(`/@${TEST_USER_USERNAME}/${slug}`)
    await expect(publicPage.getByTestId('landing-page-link')).toContainText('My Website')

    const href = await publicPage.getByTestId('landing-page-link').getAttribute('href')
    expect(href).toContain('example.com/test')
    await publicPage.close()
  })

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } })

    test('a long unbroken link label wraps', async ({ page }) => {
      const { slug } = await createTestLandingPage(TEST_USER_ID, 'Long Label Test Page')
      const longLabel = 'L'.repeat(100)
      const fitsScreen = (target: Page) =>
        target.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

      await navigateTo(page, `/my/landing-page/${slug}`)
      await page.getByTestId('landing-page-add-link-label').fill(longLabel)
      await page.getByTestId('landing-page-add-link-url').fill('https://example.com/long')
      await page.getByTestId('landing-page-add-item-button').click()
      await expect(page.getByTestId('draft-items-list-remove')).toBeVisible()
      expect(await fitsScreen(page)).toBe(true)

      await page.getByTestId('landing-page-save-content').click()
      await expect(page.locator('[data-sonner-toast][data-type="success"]')).toContainText(
        'Landing page content saved',
      )

      const publicPagePromise = page.context().waitForEvent('page')
      await page.getByTestId('landing-page-editor-preview').click()
      const publicPage = await publicPagePromise
      await expect(publicPage.getByTestId('landing-page-link')).toContainText(longLabel)
      expect(await fitsScreen(publicPage)).toBe(true)
      await publicPage.close()
    })
  })

  test('deleting a page asks for confirmation first', async ({ page }) => {
    const { slug } = await createTestLandingPage(TEST_USER_ID, 'Delete Test Page')

    await navigateTo(page, `/my/landing-page/${slug}`)
    await page.getByTestId('page-forms-delete').click()
    await page.getByTestId('page-forms-delete-confirm').click()

    await expect(page.getByTestId('landing-pages-create-button')).toBeVisible()
    await expect(page.getByText(slug)).toHaveCount(0)
  })

  test('add item button is disabled when link label or url is empty', async ({ page }) => {
    const { slug } = await createTestLandingPage(TEST_USER_ID, 'Disabled Test Page')

    await navigateTo(page, `/my/landing-page/${slug}`)

    await expect(page.getByTestId('landing-page-editor')).toBeVisible()

    await expect(page.getByTestId('landing-page-add-item-button')).toBeDisabled()

    await page.getByTestId('landing-page-add-link-label').pressSequentially('Some Label')
    await expect(page.getByTestId('landing-page-add-item-button')).toBeDisabled()

    await page.getByTestId('landing-page-add-link-url').pressSequentially('https://example.com')
    await expect(page.getByTestId('landing-page-add-item-button')).toBeEnabled()
  })

  test('shows empty-state hint when no profile links are available', async ({ page }) => {
    const user = await withCleanUser(page)
    const { slug } = await createTestLandingPage(user.id, 'Empty Hint Test Page')

    await navigateTo(page, `/my/landing-page/${slug}`)

    await expect(page.getByTestId('landing-page-editor')).toBeVisible()

    // The new user has no profile links, so switching types must show the empty state.
    await page.getByTestId('landing-page-add-type-select').click()
    await page.getByRole('listbox').getByRole('option', { name: 'Profile link' }).click()

    await expect(page.getByTestId('landing-page-add-item-empty-hint')).toBeVisible()
    await expect(page.getByTestId('landing-page-candidate-select')).toBeVisible()
    await expect(page.getByTestId('landing-page-add-item-button')).toBeDisabled()
  })
})
