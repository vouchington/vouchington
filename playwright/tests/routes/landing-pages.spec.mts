import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { TEST_USER_USERNAME, withCleanUser } from '../../helpers/auth.mts'
import {
  MOBILE_VIEWPORTS,
  assertNoHorizontalScroll,
  randomSuffix,
  requireTestValue,
} from '@vouchington/playwright'

test.describe('Landing pages', () => {
  test('renders the default public landing page and navigates to a featured review', async ({
    page,
  }) => {
    await navigateTo(page, `/@${TEST_USER_USERNAME}`)

    await expect(page.getByTestId('landing-page-title')).toContainText('Test landing page')
    await expect(page.getByTestId('landing-page-profile-link')).toContainText('Test profile link')
    await expect(page.getByTestId('landing-page-profile-link')).toHaveAttribute(
      'href',
      /example\.com\/tests-profile/,
    )
    await expect(page.getByTestId('landing-page-topic-group-name')).toContainText(
      'Chase Sapphire Referral Picks',
    )

    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href')
    expect(canonical).toContain(`/@${TEST_USER_USERNAME}`)

    const reviewLink = page.getByRole('link', { name: /My referral review/ })
    await expect(reviewLink).toBeEnabled()
    await reviewLink.click()
    await expect(page).toHaveURL(/\/review\/019c64e6-b540-7000-b000-000000000001/)
    await expect(page.getByTestId('post-detail-heading')).toContainText('My referral review')
  })

  test('renders the slug landing page', { tag: '@smoke' }, async ({ page }) => {
    await navigateTo(page, `/@${TEST_USER_USERNAME}/bonus`)

    await expect(page.getByTestId('landing-page-title')).toContainText('Bonus page')
    await expect(page.getByTestId('landing-page-referral-link')).toContainText(
      'Apply with my referral',
    )
  })

  test('public landing page has no site chrome and CTA explains free pages', async ({ page }) => {
    await navigateTo(page, `/@${TEST_USER_USERNAME}`)

    await expect(page.getByTestId('app-sidebar')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: /profile/i })).toHaveCount(0)
    await expect(page.getByLabel('Breadcrumb', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('tab', { name: /About|Activity|Posts/i })).toHaveCount(0)
    await expect(page.getByTestId('landing-page-title')).toBeVisible()
    const cta = page.getByTestId('landing-page-voucha-cta')
    await expect(cta).toBeEnabled()
    await expect(cta).toHaveAttribute('href', '/explore/referral-links')

    await cta.click()
    await expect(page).toHaveURL('/explore/referral-links')
    await expect(page.getByRole('heading', { name: 'Referral links', level: 1 })).toBeVisible()
  })

  test('clean user sees empty state and can create a landing page', async ({ page }) => {
    await withCleanUser(page)
    await navigateTo(page, '/my/landing-pages')

    await expect(page.getByTestId('landing-pages-empty-state')).toBeVisible()
    await expect(page.getByTestId('landing-pages-create-button')).toBeVisible()

    const suffix = randomSuffix()
    const slug = `pw-lp-${suffix}`
    const title = `Landing Page ${suffix}`
    const titleInput = page.getByLabel('Title', { exact: true })
    await expect(titleInput).toBeEnabled()
    await titleInput.pressSequentially(title)
    const slugInput = page.getByLabel('Slug', { exact: true })
    await expect(slugInput).toBeEnabled()
    await slugInput.pressSequentially(slug)
    const createButton = page.getByTestId('landing-pages-create-button')
    await expect(createButton).toBeEnabled()
    await createButton.click()

    await expect(page).toHaveURL(new RegExp(`/my/landing-page/${slug}$`))
    await expect(page.getByTestId('landing-page-editor')).toBeVisible()
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue(title)
  })

  test(
    'og:image meta tag points to dynamic OG image route',
    { tag: '@smoke' },
    async ({ page }) => {
      await navigateTo(page, `/@${TEST_USER_USERNAME}`)

      const ogImage = page.locator('meta[property="og:image"]')
      await expect(ogImage).toHaveAttribute('content', /\/og\/[A-Za-z0-9_-]+\?sig=/)
    },
  )

  test(
    'no horizontal overflow or small touch targets on mobile viewport',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, `/@${TEST_USER_USERNAME}`)

      await assertNoHorizontalScroll(page)

      const landingPageLinks = page.locator('a[data-item-id]')
      await expect(landingPageLinks).not.toHaveCount(0)
      const links = await landingPageLinks.all()
      const boxes = await Promise.all(links.map(link => link.boundingBox()))
      const linkBoxes = boxes.map(box =>
        requireTestValue(box, 'Landing-page CTA must have a layout box'),
      )
      for (const box of linkBoxes) expect(box.height).toBeGreaterThanOrEqual(44)
    },
  )
})

test.describe('Landing pages settings', () => {
  test.use({ storageState: AUTH_STATE })

  test('navigates from settings index to bonus editor and back', async ({ page }) => {
    await navigateTo(page, '/my/landing-pages')

    await expect(page.getByTestId('settings-page-header-title')).toContainText('Landing Pages')
    await expect(page.getByTestId('settings-page-header-description')).toContainText(
      `@${TEST_USER_USERNAME}`,
    )
    await expect(page.getByTestId('landing-pages-settings-page-title').first()).toContainText(
      'Test landing page',
    )
    await expect(page.getByTestId('landing-pages-view-live-link').first()).toBeVisible()

    const editBonusButton = page.getByTestId('landing-pages-settings-page-button-bonus')
    await expect(editBonusButton).toBeEnabled()
    await editBonusButton.click()

    await expect(page).toHaveURL(/\/my\/landing-page\/bonus$/)
    await expect(page.getByTestId('landing-page-editor')).toBeVisible()
    await expect(page.getByTestId('landing-page-editor-preview')).toBeVisible()
    await expect(page.getByTestId('landing-page-editor-preview')).toHaveAttribute(
      'href',
      new RegExp(`/@${TEST_USER_USERNAME}/bonus$`),
    )

    const backButton = page.getByTestId('landing-page-editor-back')
    await expect(backButton).toBeEnabled()
    await backButton.click()
    await expect(page).toHaveURL(/\/my\/landing-pages$/)
    await expect(page.getByTestId('settings-page-header-title')).toContainText('Landing Pages')
  })
})
