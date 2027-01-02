/**
 * A bordered box that stands on the page itself keeps its content 16px from its left edge. Lint
 * rejects more than that; less is allowed only for a small box inside another, and syntax cannot
 * tell the two apart. Runs in the browser, so it is self-contained.
 *
 * The text is measured, not the padding, so a button whose negative margin lines its label up
 * counts as aligned. Rows of controls, such as tabs, badges, and boxes narrower than most of the
 * column have spacing of their own. A long badge can fill most of a phone's width.
 */
export function readNarrowBoxes(main: Element): string[] {
  const GUTTER = 16
  const violations = new Set<string>()
  const column = main.querySelector(':scope > [data-pw="content-container"]')
  if (!column) return []
  const aside = column.querySelector('[data-pw="page-content-wrapper"] > aside')
  const content = aside?.parentElement?.firstElementChild ?? column
  const shown = (element: Element) => {
    const box = element.getBoundingClientRect()
    return (
      box.width > 1 &&
      box.height > 1 &&
      element.checkVisibility({
        // A card far down the page keeps a placeholder size until it is scrolled into view.
        contentVisibilityAuto: true,
        opacityProperty: true,
        visibilityProperty: true,
      })
    )
  }
  const px = (value: string) => Number.parseFloat(value) || 0
  const isBox = (style: CSSStyleDeclaration) =>
    px(style.borderLeftWidth) > 0 && px(style.borderRightWidth) > 0
  const firstLeft = (box: Element) => {
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    let left = Number.POSITIVE_INFINITY
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Element) {
        const control = node.matches('input, textarea, select, img, svg, video, iframe')
        if (control && shown(node)) left = Math.min(left, node.getBoundingClientRect().left)
        continue
      }
      // The legend of a fieldset sits on the border.
      const parent = node.parentElement
      if (!node.textContent?.trim() || !parent || parent.closest('legend') || !shown(parent))
        continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const line of range.getClientRects())
        if (line.width > 1) left = Math.min(left, line.left)
    }
    return left
  }
  const visit = (parent: Element) => {
    for (const child of parent.children) {
      if (!shown(child)) continue
      if (
        child.matches(
          'a, button, label, input, textarea, select, pre, img, svg, video, iframe, nav, [role="menubar"], [role="tablist"], [role="group"]:not(fieldset), [role="search"], [data-slot="badge"]',
        )
      )
        continue
      const style = getComputedStyle(child)
      if (style.position === 'absolute' || style.position === 'fixed') continue
      if (!isBox(style)) {
        visit(child)
        continue
      }
      // A frame around one field, such as a search box with an icon, is a control.
      if (!child.textContent?.trim()) continue
      const box = child.getBoundingClientRect()
      if (box.width < content.getBoundingClientRect().width * 0.6) continue
      const inset = firstLeft(child) - box.left - px(style.borderLeftWidth)
      // An image or a table may reach the edge, and then its cells hold the padding.
      if (inset > 1 && inset < GUTTER - 1) {
        const text = child.textContent?.trim().slice(0, 40) ?? ''
        violations.add(`box content is ${Math.round(inset)}px from its edge: ${text}`)
      }
    }
  }
  visit(content)
  return [...violations]
}
