/**
 * Each block of a page starts or ends at the column's edge, measured on its own. `readContentInsets`
 * reads the whole page at once, so an aligned heading hides a centred block below it. Runs in the
 * browser, so it is self-contained.
 *
 * Only blocks stacked down the page are read, and the main item of a row: the one wider than half of
 * it, or with the page title. Smaller items in a row, and content inside a visible box, have spacing of their own. An inset on one side only is an indent or room for a control.
 */
export function readInsetBlocks(main: Element): string[] {
  const violations = new Set<string>()
  const column = main.querySelector(':scope > [data-pw="content-container"]')
  if (!column) return []
  const shown = (element: Element) => {
    const box = element.getBoundingClientRect()
    return (
      box.width > 1 &&
      box.height > 1 &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  const px = (value: string) => Number.parseFloat(value) || 0
  const stacks = (style: CSSStyleDeclaration) =>
    /^(?:block|flow-root|list-item)$/.test(style.display) ||
    (style.display === 'flex' && style.flexDirection.startsWith('column')) ||
    (style.display === 'grid' && !style.gridTemplateColumns.includes(' '))
  const isBox = (style: CSSStyleDeclaration) =>
    (px(style.borderLeftWidth) > 0 && px(style.borderRightWidth) > 0) ||
    style.backgroundImage !== 'none' ||
    !/^(?:transparent|.*[,/] ?0\))$/.test(style.backgroundColor) ||
    /\s-?(?:0\.)?[1-9][\d.]*px/.test(style.boxShadow)
  const isCentredShell = (element: Element, style: CSSStyleDeclaration) =>
    element.matches('[data-pw="my-page-shell"][data-centered]') &&
    Math.abs(px(style.marginLeft) - px(style.marginRight)) <= 1

  const report = (element: Element, left: number, right: number) => {
    const text = element.textContent?.trim().slice(0, 40) || element.className
    violations.add(
      `block is inset by ${Math.round(left)}px left, ${Math.round(right)}px right: ${text}`,
    )
  }

  // Centred text or icons show no edges, so their padding is not a margin.
  const isCentred = (style: CSSStyleDeclaration) =>
    style.textAlign === 'center' || style.justifyContent === 'center'
  const visit = (parent: Element, outerLeft: number, outerRight: number) => {
    for (const child of parent.children) {
      const style = getComputedStyle(child)
      if (!shown(child) || isCentred(style)) continue
      if (style.position === 'absolute' || style.position === 'fixed') continue
      const centredShell = isCentredShell(child, style)
      const box = isBox(style)
      const inset = (side: 'Left' | 'Right') =>
        (centredShell ? 0 : px(style[`margin${side}`])) + (box ? 0 : px(style[`padding${side}`]))
      const left = outerLeft + inset('Left')
      const right = outerRight + inset('Right')
      const block = /^(?:block|flow-root|list-item|flex|grid|table)$/.test(style.display)
      if (block && Math.min(left, right) > 1 && !child.matches('a, button')) {
        report(child, left, right)
        continue
      }
      if (!block || box || child.matches('table')) continue
      if (stacks(style)) {
        visit(child, left, right)
        continue
      }
      const half = child.getBoundingClientRect().width / 2
      const item = [...child.children].find(
        part => part.getBoundingClientRect().width > half || part.querySelector('h1'),
      )
      if (!item || !shown(item)) continue
      const itemStyle = getComputedStyle(item)
      if (isBox(itemStyle) || isCentred(itemStyle) || item.matches('a, button')) continue
      // The other items may reach the edges, so the main one is measured from its own box.
      const itemLeft = px(itemStyle.paddingLeft)
      const itemRight = px(itemStyle.paddingRight)
      if (Math.min(itemLeft, itemRight) > 1) report(item, itemLeft, itemRight)
      else visit(item, itemLeft, itemRight)
    }
  }
  const aside = [...column.querySelectorAll('[data-pw="page-content-wrapper"] > aside')].find(shown)
  visit(aside?.parentElement?.firstElementChild ?? column, 0, 0)
  return [...violations]
}
