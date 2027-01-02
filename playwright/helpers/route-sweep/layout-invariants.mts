import { expect, type Locator, type Page } from '@playwright/test'
import { SHORT_WAIT_TIMEOUT_MS } from '../timeouts.mts'
import { assertBreadcrumbTrail } from './breadcrumb-trail.mts'
import type { RouteSweepPersona } from './catalog.mts'
import { readControlHeights } from './control-heights.mts'
import { readMarginViolations } from './margins.mts'
import { readToggleOverlaps } from './toggle-overlap.mts'

/**
 * Layout defects a reader can see, read from the rendered DOM. Syntax cannot tell
 * what is visible or where it lands, so these run in the browser.
 *
 * - The page title sits above the page's tabs.
 * - The floating aside toggle takes no layout height and covers no text or control.
 * - Two dividers never meet with nothing visible between them, even across hidden wrappers.
 * - No group of choices offers only one choice.
 * - Every control beside a search field is as tall as the field.
 * - Side margins follow DESIGN-SYSTEM.md#margins (see `readMarginViolations`).
 */
export async function readLayoutViolations(
  root: Locator,
  { margins = true }: { margins?: boolean } = {},
): Promise<string[]> {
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
  return [
    ...structure,
    ...(await root.evaluate(readToggleOverlaps)),
    ...(await root.evaluate(readControlHeights)),
    ...(margins ? await readMarginViolations(root) : []),
  ]
}

const STANDALONE_PATTERNS = new Set(['/landing/[idOrUsername]', '/landing/[idOrUsername]/[slug]'])

export async function assertRouteLayout(
  page: Page,
  persona: RouteSweepPersona,
  route: { path: string; pattern: string },
  width: string,
): Promise<void> {
  await assertBreadcrumbTrail(page, {
    pattern: route.pattern,
    label: `[${persona}] ${route.path} (${width})`,
  })
  // Standalone @name pages have no app shell and keep their own look.
  const margins = !STANDALONE_PATTERNS.has(route.pattern)
  await expect
    .poll(() => readLayoutViolations(page.locator('main'), { margins }), {
      message: `[${persona}] ${route.path} (${width}): layout defect`,
      timeout: SHORT_WAIT_TIMEOUT_MS,
      intervals: [50, 100],
    })
    .toStrictEqual([])
}

/** For pages the sweep does not open, such as those only an administrator can. */
export async function assertRouteMargins(
  page: Page,
  route: { path: string; pattern: string },
  width: string,
): Promise<void> {
  if (STANDALONE_PATTERNS.has(route.pattern)) return
  await expect
    .poll(() => readMarginViolations(page.locator('main')), {
      message: `${route.path} (${width}): margin defect`,
      timeout: SHORT_WAIT_TIMEOUT_MS,
      intervals: [50, 100],
    })
    .toStrictEqual([])
}
