import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test, type Locator } from '../../helpers/test.mts'
import { DESKTOP_VIEWPORT, MOBILE_VIEWPORTS, requireTestValue } from '@vouchington/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { collapseSidebar } from '../../helpers/layout-collapse.mts'
import { SHORT_WAIT_TIMEOUT_MS } from '../../helpers/timeouts.mts'

async function getRoundedHeight(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return Math.round(box!.height)
}

test.describe('Topbar', () => {
  test('logo is left-aligned next to sidebar trigger', { tag: '@smoke' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await navigateTo(page, '/')
    await collapseSidebar(page)

    const triggerBox = await page.locator('[data-sidebar="trigger"]').boundingBox()
    const logoBox = await page.getByTestId('navbar-logo').boundingBox()
    const searchBox = await page.getByTestId('navbar-search-button').boundingBox()
    const trigger = requireTestValue(triggerBox, 'Expected sidebar trigger box')
    const logo = requireTestValue(logoBox, 'Expected navbar logo box')
    const search = requireTestValue(searchBox, 'Expected navbar search box')
    expect(trigger.x).toBeLessThan(logo.x)
    expect(logo.x).toBeLessThan(search.x)
    expect(logo.x + logo.width).toBeLessThan(1280 / 4)
  })

  test('CMD+K opens search dialog and navigates to selected page shortcut', async ({ page }) => {
    await navigateTo(page, '/')
    await page.keyboard.press('ControlOrMeta+k')
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('dialog-overlay')).toBeVisible()

    const searchInput = page.getByTestId('search-input')
    await expect(searchInput).toBeVisible()
    await searchInput.pressSequentially('Sources')

    const sourcesShortcut = page.getByTestId('search-page-shortcut-sources')
    await expect(sourcesShortcut).toBeVisible({ timeout: SHORT_WAIT_TIMEOUT_MS })
    await sourcesShortcut.click()

    await expect(page).toHaveURL('/sources')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('search button click opens search dialog and navigates to Discussions', async ({ page }) => {
    await navigateTo(page, '/')
    const searchButton = page.getByTestId('navbar-search-button')
    await expect(searchButton).toHaveAttribute(
      'aria-label',
      /Search\.\.\. (?:⌘|Ctrl) K, Open search/,
    )
    await searchButton.click()

    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('dialog-overlay')).toBeVisible()

    const searchInput = page.getByTestId('search-input')
    await searchInput.pressSequentially('Discussions')

    const discussionsShortcut = page.getByTestId('search-page-shortcut-discussions')
    await expect(discussionsShortcut).toBeVisible({ timeout: SHORT_WAIT_TIMEOUT_MS })
    await discussionsShortcut.click()

    await expect(page).toHaveURL('/discussions')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test(
    'search control keeps visible text and compact visual height on mobile and desktop',
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize(MOBILE_VIEWPORTS['iphone-se'])
      await navigateTo(page, '/')
      const mobileSearchButton = page.getByTestId('navbar-search-button')
      await expect(mobileSearchButton).toContainText('Search...')
      const mobileButtonBox = await mobileSearchButton.boundingBox()
      expect(mobileButtonBox).not.toBeNull()
      expect(mobileButtonBox!.height).toBeGreaterThanOrEqual(44)
      expect(await getRoundedHeight(page.getByTestId('navbar-search-shell'))).toBe(32)
      await page.setViewportSize(DESKTOP_VIEWPORT)
      await expect(page.getByTestId('navbar-search-button')).toContainText('Search...')
      expect(await getRoundedHeight(page.getByTestId('navbar-search-shell'))).toBe(32)
    },
  )

  test('search collapses to a 44px icon-only button at 390px and opens search', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await navigateTo(page, '/')
    const searchButton = page.getByTestId('navbar-search-button')
    await expect(page.getByTestId('navbar-search-label')).toBeHidden()
    const buttonBox = requireTestValue(await searchButton.boundingBox(), 'Expected search box')
    expect(buttonBox.width).toBeGreaterThanOrEqual(44)
    expect(buttonBox.width).toBeLessThan(60)
    expect(buttonBox.height).toBeGreaterThanOrEqual(44)
    await searchButton.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('search-input')).toBeVisible()
  })

  test('Sign In button navigates to /login for unauthenticated users', async ({ page }) => {
    await navigateTo(page, '/')
    await expect(page.getByTestId('navbar-profile-menu-button')).toHaveCount(0)

    const signInLink = page.getByTestId('navbar-signin-link')
    await expect(signInLink).toHaveAttribute('href', '/login')
    await signInLink.click()

    await expect(page).toHaveURL('/login')
    await expect(page.getByTestId('login-form-heading')).toBeVisible()
  })

  test('navbar logo navigates from /discussions to home', async ({ page }) => {
    await navigateTo(page, '/discussions')
    const logo = page.getByTestId('navbar-logo')
    await expect(logo).toHaveAttribute('href', '/')
    await logo.click()

    await expect(page).toHaveURL('/')
    await expect(page.getByTestId('landing-hero-heading')).toBeVisible()
  })
})

test.describe('Topbar of a signed-in member on a narrow phone', () => {
  test.use({ storageState: AUTH_STATE, viewport: { width: 320, height: 568 } })

  test('shows every button in full, without covering the logo', async ({ page }) => {
    await navigateTo(page, '/discussions')
    await expect(page.getByTestId('navbar-profile-menu-button')).toBeVisible()

    const boxOf = async (testId: string) =>
      requireTestValue(await page.getByTestId(testId).boundingBox(), `Expected a box for ${testId}`)
    const logo = await boxOf('navbar-logo')
    const search = await boxOf('navbar-search-button')
    const inbox = await boxOf('inbox-open-button')
    const write = await boxOf('navbar-write-button')
    const profile = await boxOf('navbar-profile-menu-button')

    expect(logo.width).toBeGreaterThanOrEqual(44)
    expect(logo.x + logo.width).toBeLessThanOrEqual(search.x)
    expect(search.width).toBeGreaterThanOrEqual(44)
    expect(inbox.width).toBeGreaterThanOrEqual(32)
    expect(write.width).toBeGreaterThanOrEqual(40)
    expect(profile.width).toBeGreaterThanOrEqual(32)
  })
})
