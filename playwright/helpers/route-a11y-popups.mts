import { AxeBuilder } from '@axe-core/playwright'
import { expect, type Locator, type Page } from '@playwright/test'

type Violations = Awaited<ReturnType<AxeBuilder['analyze']>>['violations']

const SIDEBAR = '[data-sidebar="sidebar"][data-mobile="true"]'
const TRIGGER = 'button[aria-haspopup]:visible:enabled, button[role="combobox"]:visible:enabled'

interface PopupCheckOptions {
  /** Named in the failure message. */
  path: string
  tags: string[]
  /** Also opens the menus outside the main content, which are the same on every page. */
  includeShell: boolean
  expectNoViolations: (violations: Violations, name: string) => void
}

/**
 * Opens each menu and dialog of the page with the keyboard, checks what opened in both themes, and
 * closes it with Escape. The focus must then be back on the button. The page is in the light theme
 * before and after.
 *
 * It finds buttons that say they open something. A dialog opened by an ordinary button is not found,
 * and needs a story, where Storybook runs the same rules.
 */
export async function assertPopupsAccessible(page: Page, options: PopupCheckOptions) {
  const { path, includeShell } = options
  const triggers = page.locator(TRIGGER)
  for (const { index, name } of await findTriggers(triggers, includeShell)) {
    // oxlint-disable-next-line no-await-in-loop -- opening one menu closes the last
    await assertPopupAccessible(page, triggers.nth(index), `${path}, opened by ${name}`, options)
  }
}

/** Does the same for the sidebar of a phone, which is a closed dialog until its button opens it. */
export async function assertPhoneSidebarAccessible(page: Page, options: PopupCheckOptions) {
  const name = `${options.path}, sidebar`
  const toggle = page.getByTestId('sidebar-trigger')
  const sidebar = page.locator(SIDEBAR)
  await toggle.press('Enter')
  await expect(sidebar, `${name}: Enter opens it`).toBeVisible()
  await assertBothThemes(page, SIDEBAR, name, options)

  const triggers = sidebar.locator(TRIGGER)
  await expect(triggers, `${name}: holds the menu that switches sections`).not.toHaveCount(0)
  for (const { index, name: button } of await findTriggers(triggers, true)) {
    // oxlint-disable-next-line no-await-in-loop -- opening one menu closes the last
    await assertPopupAccessible(page, triggers.nth(index), `${name}, opened by ${button}`, options)
  }

  await page.keyboard.press('Escape')
  await expect(sidebar, `${name}: Escape closes it`).toBeHidden()
  await expect(toggle, `${name}: the focus returns to the button`).toBeFocused()
}

/** One button of each kind: rows repeat theirs, and all select lists are the same component. */
async function findTriggers(triggers: Locator, includeShell: boolean) {
  const found = await triggers.evaluateAll(buttons =>
    buttons.map((button, index) => ({
      index,
      isSelect: button.getAttribute('role') === 'combobox',
      isShell: !button.closest('main'),
      name:
        button.getAttribute('data-pw') ??
        button.getAttribute('aria-label') ??
        button.textContent.trim(),
    })),
  )
  const kinds = new Set<string>()
  return found.filter(({ isSelect, isShell, name }) => {
    const kind = isSelect ? 'select' : name
    if ((isShell && !includeShell) || kinds.has(kind)) return false
    kinds.add(kind)
    return true
  })
}

async function assertPopupAccessible(
  page: Page,
  trigger: Locator,
  name: string,
  options: PopupCheckOptions,
) {
  await trigger.press('Enter')
  await expect(trigger, `${name}: Enter opens it`).toHaveAttribute('aria-expanded', 'true')
  const popupId = await trigger.getAttribute('aria-controls')
  const selector = `[id="${popupId}"]`
  const popup = page.locator(selector)
  await expect(popup, `${name}: the button names what it opens`).toBeVisible()

  await assertBothThemes(page, selector, name, options)

  await page.keyboard.press('Escape')
  await expect(popup, `${name}: Escape closes it`).toBeHidden()
  await expect(trigger, `${name}: the focus returns to the button`).toBeFocused()
}

async function assertBothThemes(
  page: Page,
  selector: string,
  name: string,
  { tags, expectNoViolations }: PopupCheckOptions,
) {
  const light = await new AxeBuilder({ page }).include(selector).withTags(tags).analyze()
  expectNoViolations(light.violations, `${name} (light theme)`)
  const html = page.locator('html')
  await html.evaluate(element => element.classList.add('dark'))
  const dark = await new AxeBuilder({ page })
    .include(selector)
    .withRules(['color-contrast'])
    .analyze()
  expectNoViolations(dark.violations, `${name} (dark theme)`)
  await html.evaluate(element => element.classList.remove('dark'))
}
