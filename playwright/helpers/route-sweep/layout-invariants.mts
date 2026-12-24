import { expect, type Locator, type Page } from '@playwright/test'
import { SHORT_WAIT_TIMEOUT_MS } from '../timeouts.mts'
import { KNOWN_LONE_TAB_PATTERNS } from './aliases.mts'
import type { RouteSweepPersona } from './catalog.mts'
import { readToggleOverlaps } from './toggle-overlap.mts'

/**
 * Layout defects a reader can see, read from the rendered DOM. Syntax cannot tell
 * what is visible or where it lands, so these run in the browser.
 *
 * - The page title sits above the page's tabs.
 * - The floating aside toggle takes no layout height and covers no text or control.
 * - Two dividers never meet with nothing visible between them, even across hidden wrappers.
 * - No group of choices offers only one choice.
 */
export async function readLayoutViolations(root: Locator): Promise<string[]> {
  const structure = await root.evaluate(container => {
    const violations: string[] = []
    const shown = (element: Element) => {
      const box = element.getBoundingClientRect()
      // Screen-reader-only content is a 1px box.
      return (
        box.width > 1 &&
        box.height > 1 &&
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
    }
    const name = (element: Element) => {
      const id = element.getAttribute('data-pw')
      return id ? `[data-pw=${id}]` : element.tagName.toLowerCase()
    }
    const all = (selector: string) => [...container.querySelectorAll(selector)].filter(shown)
    const hasTextBox = (node: Node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return [...range.getClientRects()].some(box => box.width > 1 && box.height > 1)
    }

    const title = all('h1')[0]
    const tabs = all('[data-pw="entity-menubar-nav"], [role="tablist"], [role="menubar"]').find(
      element => !element.closest('form, [role="dialog"]'),
    )
    if (title && tabs) {
      const gap = tabs.getBoundingClientRect().top - title.getBoundingClientRect().bottom
      if (gap < -1) violations.push(`page title is not above ${name(tabs)}`)
    }

    const separators = '[data-pw="separator"][data-orientation="horizontal"], hr'
    const walker = document.createTreeWalker(
      container,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    )
    let openDivider: Element | null = null
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Element) {
        if (node.matches(separators)) {
          // A divider is 1px tall, so only its visibility matters.
          if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
          if (openDivider) violations.push('two dividers have nothing visible between them')
          openDivider = node
        } else if (node.matches('img, svg, input, textarea, select, video, canvas, iframe')) {
          if (shown(node)) openDivider = null
        }
      } else if (node.textContent?.trim()) {
        const parent = node.parentElement
        if (parent && shown(parent) && hasTextBox(node)) openDivider = null
      }
    }

    // A disabled option is a placeholder, not a choice.
    for (const group of all('[role="tablist"], [role="radiogroup"], [role="menubar"], select')) {
      const options = [
        ...group.querySelectorAll('[role="tab"], [role="radio"], [role="menuitem"], option'),
      ].filter(option => !option.matches(':disabled, [aria-disabled="true"], [data-disabled]'))
      if (options.length === 1) violations.push(`${name(group)} offers only one choice`)
    }
    return violations
  })
  return [...structure, ...(await root.evaluate(readToggleOverlaps))]
}

const LONE_TAB_VIOLATION = '[data-pw=entity-menubar-nav] offers only one choice'

export async function assertRouteLayout(
  page: Page,
  persona: RouteSweepPersona,
  route: { path: string; pattern: string },
  width: string,
): Promise<void> {
  // The known lone tabs are a signed-out defect; signed-in tab bars stay checked.
  const loneTabKnown = persona === 'signed-out' && !!KNOWN_LONE_TAB_PATTERNS[route.pattern]
  const readDefects = async () => {
    const defects = await readLayoutViolations(page.locator('main'))
    if (!loneTabKnown) return defects
    return defects.filter(defect => defect !== LONE_TAB_VIOLATION)
  }
  await expect
    .poll(readDefects, {
      message: `[${persona}] ${route.path} (${width}): layout defect`,
      timeout: SHORT_WAIT_TIMEOUT_MS,
      intervals: [50, 100],
    })
    .toStrictEqual([])
}
