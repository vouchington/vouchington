/**
 * Browser zoom gives the page a smaller window: a 1280x720 window at 400% is 320x180. The route sweep
 * checks that width on every page. This checks the height, which hurts what does not scroll with
 * the page: one popup of each shared component, and the cookie banner.
 */
import { requireTestValue } from '@vouchington/playwright'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { assertPopupReachable } from '../../helpers/popup-reach.mts'
import { expect, test, type Page } from '../../helpers/test.mts'

const ZOOMED = { width: 320, height: 180 }

async function assertTriggerOpensReachable(page: Page, testId: string) {
  const trigger = page.getByTestId(testId)
  await trigger.scrollIntoViewIfNeeded()
  await trigger.press('Enter')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const id = requireTestValue(await trigger.getAttribute('aria-controls'), 'Expected a popup id')
  await assertPopupReachable(page.locator(`[id="${id}"]`), `${testId} at 400% zoom`)
}

async function assertOpensReachable(page: Page, path: string, testId: string) {
  await page.setViewportSize(ZOOMED)
  await navigateTo(page, path)
  await assertTriggerOpensReachable(page, testId)
}

test.describe('Zoom', () => {
  test('pinch zoom is allowed', async ({ request }) => {
    const html = await (await request.get('/')).text()
    const viewport = /<meta name="viewport"[^>]*>/.exec(html)?.[0]
    expect(viewport).toContain('width=device-width')
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/)
  })

  test('the popup check reports what a person cannot reach', async ({ page }) => {
    const box = 'width:100px;height:40px;overflow-x:hidden;white-space:nowrap'
    await page.setContent(
      `<div data-pw="clipped" style="${box}"><span style="display:inline-block;width:150px"></span><button>Far</button></div><div data-pw="empty">text</div>`,
    )
    await expect(assertPopupReachable(page.getByTestId('clipped'), 'clipped')).rejects.toThrow(
      'cannot reach Far',
    )
    await expect(assertPopupReachable(page.getByTestId('empty'), 'empty')).rejects.toThrow(
      'no visible controls',
    )
  })

  test('the filter menu and a select in it stay in the window', async ({ page }) => {
    await assertOpensReachable(page, '/articles', 'filter-menu-trigger')
    await assertTriggerOpensReachable(page, 'post-time-range-trigger')
  })

  test('a dropdown menu stays in the window', async ({ page }) => {
    await assertOpensReachable(page, '/articles', 'post-type-title-dropdown-trigger')
  })

  test('the cookie banner leaves half of the window and its buttons can be reached', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.removeItem('cookie-consent')
    })
    await page.setViewportSize(ZOOMED)
    await navigateTo(page, '/')
    const banner = page.getByTestId('cookie-consent-banner')
    await assertPopupReachable(banner, 'cookie banner at 400% zoom')
    const box = requireTestValue(await banner.boundingBox(), 'Expected a layout box')
    expect(box.height).toBeLessThanOrEqual(ZOOMED.height / 2)
  })

  test.describe('signed in', () => {
    test.use({ storageState: AUTH_STATE })

    test('a tab menu stays in the window', async ({ page }) => {
      await assertOpensReachable(page, '/my/account-status', 'settings-nav-profile-tab')
    })

    test('the inbox stays in the window', async ({ page }) => {
      await assertOpensReachable(page, '/my/account-status', 'inbox-open-button')
    })

    test('a confirmation stays in the window', async ({ page }) => {
      await assertOpensReachable(page, '/my/data', 'delete-account-open-dialog')
    })
  })
})
