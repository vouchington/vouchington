/**
 * How far content starts inside the page and inside each card. Runs in the browser, so it is
 * self-contained.
 *
 * - Page content starts and ends at the column's edges, with no extra inset on one or both sides.
 * - Content in a card starts at most 16px from the card's border, counting nested boxes.
 *
 * Insets are added up from padding and margin instead of measured from text, so
 * centred or short text does not look like a wide margin.
 */
export function readContentInsets(main: Element): string[] {
  const GUTTER = 16
  const violations = new Set<string>()
  const column =
    main.querySelector(':scope > [data-pw="content-container"]') ??
    main.querySelector('[data-pw="page-content-wrapper"]') ??
    main
  const shown = (element: Element) => {
    const box = element.getBoundingClientRect()
    return (
      box.width > 1 &&
      box.height > 1 &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  const px = (value: string) => Number.parseFloat(value) || 0
  // A Tailwind ring is a box shadow. Its unused layers have only zero lengths.
  const hasFill = (style: CSSStyleDeclaration) =>
    style.backgroundImage !== 'none' ||
    !/^(?:transparent|.*[,/] ?0\))$/.test(style.backgroundColor) ||
    /\s-?(?:0\.)?[1-9][\d.]*px/.test(style.boxShadow)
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
        // Settings pages are centred by design. Only their shell may do it, and only evenly.
        const centredShell =
          child.matches('[data-pw="my-page-shell"][data-centered]') &&
          Math.abs(px(style.marginLeft) - px(style.marginRight)) <= 1
        const childLeft = outerLeft + (centredShell ? 0 : px(style.marginLeft))
        const childRight = outerRight + (centredShell ? 0 : px(style.marginRight))
        const bordered = px(style.borderLeftWidth) > 0 && px(style.borderRightWidth) > 0
        // A table's cells pad its columns, not the page.
        const isBox = bordered || hasFill(style) || child.matches('table')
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

  const aside = [...column.querySelectorAll('[data-pw="page-content-wrapper"] > aside')].find(shown)
  const page = insets(aside?.parentElement?.firstElementChild ?? column, true)
  // Without any column, `main` itself is measured, and only its boxes can be checked.
  if (column !== main && Number.isFinite(page.left) && (page.left > 1 || page.right > 1)) {
    violations.add(
      `page content is inset by ${Math.round(page.left)}px left, ${Math.round(page.right)}px right`,
    )
  }

  for (const card of main.querySelectorAll('[data-pw="card"]')) {
    if (!shown(card)) continue
    const inset = insets(card, false)
    if (!Number.isFinite(inset.left)) continue
    if (inset.left > GUTTER + 1 || inset.right > GUTTER + 1) {
      const heading = card.textContent?.trim().slice(0, 40) ?? ''
      violations.add(
        `card content is inset by ${Math.round(inset.left)}px left, ${Math.round(inset.right)}px right: ${heading}`,
      )
    }
  }
  return [...violations]
}
