import { expect, type Locator, type Page } from '@playwright/test'
import { SHORT_WAIT_TIMEOUT_MS } from '../timeouts.mts'
import { KNOWN_LONE_TAB_PATTERNS } from './aliases.mts'

/**
 * Layout defects a reader can see, read from one pass over the rendered DOM. Syntax cannot tell
 * what is visible or where it lands, so these run in the browser.
 *
 * - The page title sits above the page's tabs.
 * - The floating aside toggle covers no text or control.
 * - Two dividers never meet with nothing visible between them, even across hidden wrappers.
 * - No group of choices offers only one choice.
 */
export async function readLayoutViolations(root: Locator): Promise<string[]> {
  return root.evaluate(container => {
    type Box = { left: number; top: number; right: number; bottom: number }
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
    const textBoxes = (node: Node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return [...range.getClientRects()]
        .filter(box => box.width > 1 && box.height > 1)
        .map(box => {
          // Trim the leading a line box carries above and below its glyphs.
          const leading = box.height * 0.15
          return new DOMRect(box.x, box.y + leading, box.width, box.height - 2 * leading)
        })
    }

    const title = all('h1')[0]
    const tabs = all('[data-pw="entity-menubar-nav"], [role="tablist"]').find(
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
        if (parent && shown(parent) && textBoxes(node).length > 0) openDivider = null
      }
    }

    const toggle = document.querySelector('[data-pw="aside-toggle-button"]')
    if (toggle && shown(toggle)) {
      // The part of a box that is painted: truncated text keeps its full width in the DOM.
      const painted = (box: Box, from: Element | null): Box => {
        let { left, top, right, bottom } = box
        for (let element = from; element; element = element.parentElement) {
          if (getComputedStyle(element).overflow === 'visible') continue
          const clip = element.getBoundingClientRect()
          left = Math.max(left, clip.left)
          top = Math.max(top, clip.top)
          right = Math.min(right, clip.right)
          bottom = Math.min(bottom, clip.bottom)
        }
        return { left, top, right, bottom }
      }
      // A 2px graze hides nothing.
      const covers = (hit: Box, box: Box) =>
        Math.min(box.right, hit.right) - Math.max(box.left, hit.left) > 2 &&
        Math.min(box.bottom, hit.bottom) - Math.max(box.top, hit.top) > 2
      // Controls must clear the whole tap target; text only has to clear the visible icon.
      const target = toggle.getBoundingClientRect()
      const icon = (toggle.querySelector('svg') ?? toggle).getBoundingClientRect()
      const control = all('a[href], button, input, select, textarea').find(
        element =>
          element !== toggle &&
          covers(target, painted(element.getBoundingClientRect(), element.parentElement)),
      )
      if (control) violations.push(`aside toggle covers ${name(control)}`)
      const text = all('h1, h2, h3, p, li, label, span').find(element =>
        [...element.childNodes].some(
          child =>
            child.nodeType === Node.TEXT_NODE &&
            textBoxes(child).some(box => covers(icon, painted(box, element))),
        ),
      )
      if (text) violations.push(`aside toggle covers text in ${name(text)}`)
    }

    // Editors keep a lone tab as a label, and a disabled option is a placeholder, not a choice.
    for (const group of all('[role="tablist"], [role="radiogroup"], [role="menubar"], select')) {
      if (group.closest('[data-pw="content-editor"]')) continue
      const options = [
        ...group.querySelectorAll('[role="tab"], [role="radio"], [role="menuitem"], option'),
      ]
      const only = options.length === 1 ? options[0]! : null
      if (only && !only.matches(':disabled, [aria-disabled="true"], [data-disabled]')) {
        violations.push(`${name(group)} offers only one choice`)
      }
    }
    return violations
  })
}

const LONE_TAB_VIOLATION = '[data-pw=entity-menubar-nav] offers only one choice'

export async function assertRouteLayout(page: Page, where: string, pattern: string): Promise<void> {
  const readDefects = async () => {
    const defects = await readLayoutViolations(page.locator('main'))
    if (!KNOWN_LONE_TAB_PATTERNS[pattern]) return defects
    return defects.filter(defect => defect !== LONE_TAB_VIOLATION)
  }
  await expect
    .poll(readDefects, {
      message: `${where}: layout defect`,
      timeout: SHORT_WAIT_TIMEOUT_MS,
      intervals: [50, 100],
    })
    .toStrictEqual([])
}
