// Wide enough to show a content column that stops growing before its 16px margins do.
export const ROUTE_SWEEP_WIDE_VIEWPORT = { width: 1512, height: 900 } as const

/**
 * Side margins a reader can see, read from the rendered page. Runs in the browser, so it
 * must not use anything outside its own body.
 *
 * - The content column has the same space to its left and right inside `main`: 16px until the
 *   column reaches its maximum width.
 * - The aside sits 16px from the content and ends where the content column ends.
 * - Page content starts and ends at the column's edges, with no extra inset on one or both sides.
 * - Content in a card starts at most 16px from the card's border, counting nested boxes.
 * - Padding of nested boxes does not add up to more than 16px on both sides unless a border or
 *   background shows the reader a box. A link or button is its own box: its padding is the area
 *   to click. A negative margin takes padding back.
 *
 * Insets are added up from padding, border and margin instead of measured from text, so
 * centred or short text does not look like a wide margin.
 */
export function readMarginViolations(main: Element): string[] {
  const GUTTER = 16
  const MAX_COLUMN = 1440
  const violations: string[] = []
  const shared = main.querySelector(':scope > [data-pw="content-container"]')
  if (!shared) violations.push('page is not in the content column of the root layout')
  const column = shared ?? main.querySelector('[data-pw="page-content-wrapper"]') ?? main

  const shown = (element: Element) => {
    const box = element.getBoundingClientRect()
    return (
      box.width > 1 &&
      box.height > 1 &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  const differs = (a: number, b: number) => Math.abs(a - b) > 1
  const px = (value: string) => Number.parseFloat(value) || 0

  const mainBox = main.getBoundingClientRect()
  const columnBox = column.getBoundingClientRect()
  const left = columnBox.left - mainBox.left
  const right = mainBox.right - columnBox.right
  // Without any column, `main` itself is measured, and only its boxes can be checked.
  const hasColumn = column !== main
  if (hasColumn && differs(left, right)) {
    violations.push(`page margins differ: ${Math.round(left)}px left, ${Math.round(right)}px right`)
  } else if (hasColumn && differs(left, GUTTER) && columnBox.width < MAX_COLUMN - 1) {
    violations.push(`page margins are ${Math.round(left)}px`)
  }

  const aside = [...column.querySelectorAll('[data-pw="page-content-wrapper"] > aside')].find(shown)
  const content = aside?.parentElement?.firstElementChild
  if (aside && content && content !== aside) {
    const asideBox = aside.getBoundingClientRect()
    const contentBox = content.getBoundingClientRect()
    // Below the desktop breakpoint the aside stacks under the content.
    if (asideBox.top < contentBox.bottom && asideBox.left >= contentBox.right - 1) {
      const gap = asideBox.left - contentBox.right
      if (differs(gap, GUTTER)) violations.push(`aside gap is ${Math.round(gap)}px`)
      if (differs(asideBox.right, columnBox.right)) {
        violations.push('aside does not end at the edge of the content column')
      }
    }
  }

  const hasBackground = (style: CSSStyleDeclaration) =>
    style.backgroundImage !== 'none' || !/^(?:transparent|.*[,/] ?0\))$/.test(style.backgroundColor)
  const isLeaf = (element: Element) =>
    element.matches('img, svg, input, textarea, select, button, video, canvas, iframe, hr') ||
    [...element.childNodes].some(
      node => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()),
    )
  /** The smallest inset of any content inside `box`, on each side. */
  const insets = (box: Element, stopAtCards: boolean) => {
    let minLeft = Number.POSITIVE_INFINITY
    let minRight = Number.POSITIVE_INFINITY
    const visit = (element: Element, outerLeft: number, outerRight: number) => {
      for (const child of element.children) {
        if (!shown(child)) continue
        const style = getComputedStyle(child)
        // Content taken out of the flow does not set the margin.
        if (style.position === 'absolute' || style.position === 'fixed') continue
        const childLeft = outerLeft + px(style.marginLeft)
        const childRight = outerRight + px(style.marginRight)
        const bordered = px(style.borderLeftWidth) > 0 && px(style.borderRightWidth) > 0
        // A table's cells pad its columns, not the page.
        const isBox = bordered || hasBackground(style) || child.matches('table')
        if (isLeaf(child) || (stopAtCards && isBox)) {
          // A control's or a card's own padding is inside its edge.
          const edge = isBox || child.matches('button, input, textarea, select')
          minLeft = Math.min(minLeft, childLeft + (edge ? 0 : px(style.paddingLeft)))
          // Centred text shows no right edge, so its padding is not a right margin.
          const centred = !edge && style.textAlign === 'center'
          minRight = centred
            ? Math.min(minRight, 0)
            : Math.min(minRight, childRight + (edge ? 0 : px(style.paddingRight)))
          continue
        }
        visit(child, childLeft + px(style.paddingLeft), childRight + px(style.paddingRight))
      }
    }
    const own = getComputedStyle(box)
    visit(box, px(own.paddingLeft), px(own.paddingRight))
    return { left: minLeft, right: minRight }
  }

  const page = insets(content ?? column, true)
  if (hasColumn && Number.isFinite(page.left) && (page.left > 1 || page.right > 1)) {
    violations.push(
      `page content is inset by ${Math.round(page.left)}px left, ${Math.round(page.right)}px right`,
    )
  }

  const wide = new Set<string>()
  for (const card of main.querySelectorAll('[data-pw="card"]')) {
    if (!shown(card)) continue
    const inset = insets(card, false)
    if (!Number.isFinite(inset.left)) continue
    if (inset.left > GUTTER + 1 || inset.right > GUTTER + 1) {
      const heading = card.textContent?.trim().slice(0, 40) ?? ''
      wide.add(
        `card content is inset by ${Math.round(inset.left)}px left, ${Math.round(inset.right)}px right: ${heading}`,
      )
    }
  }

  const stacked = (element: Element, outerLeft: number, outerRight: number) => {
    for (const child of element.children) {
      if (!shown(child)) continue
      const style = getComputedStyle(child)
      const boxed =
        px(style.borderLeftWidth) > 0 ||
        hasBackground(style) ||
        style.position === 'absolute' ||
        style.position === 'fixed' ||
        child.matches('a, button, [role="button"], input, textarea, select')
      const childLeft =
        (boxed ? 0 : outerLeft + Math.min(0, px(style.marginLeft))) + px(style.paddingLeft)
      const childRight =
        (boxed ? 0 : outerRight + Math.min(0, px(style.marginRight))) + px(style.paddingRight)
      // Padding on one side only makes room for something, such as a list marker or an icon.
      if (isLeaf(child) && Math.min(childLeft, childRight) > GUTTER + 1) {
        const text = child.textContent?.trim().slice(0, 40) ?? ''
        wide.add(
          `padding adds up to ${Math.round(childLeft)}px left, ${Math.round(childRight)}px right: ${text}`,
        )
        continue
      }
      stacked(child, childLeft, childRight)
    }
  }
  stacked(column, 0, 0)
  return [...violations, ...wide]
}
