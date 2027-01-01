/**
 * Padding of nested boxes does not add up to more than 16px on both sides unless a border, ring
 * or background shows the reader a box. A link or button is its own box: its padding is the area
 * to click, but the padding around it still counts. A negative margin takes padding back. Runs in the browser, so it is self-contained.
 */
export function readStackedPadding(main: Element): string[] {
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
  const report = (element: Element, left: number, right: number) => {
    const text = element.textContent?.trim().slice(0, 40) ?? ''
    violations.add(
      `padding adds up to ${Math.round(left)}px left, ${Math.round(right)}px right: ${text}`,
    )
  }
  const stacked = (element: Element, outerLeft: number, outerRight: number) => {
    for (const child of element.children) {
      if (!shown(child)) continue
      const style = getComputedStyle(child)
      const control = child.matches('a, button, [role="button"], input, textarea, select')
      const floating = style.position === 'absolute' || style.position === 'fixed'
      const boxed = control || floating || px(style.borderLeftWidth) > 0 || hasFill(style)
      const aroundLeft = outerLeft + Math.min(0, px(style.marginLeft))
      const aroundRight = outerRight + Math.min(0, px(style.marginRight))
      if (control && !floating && Math.min(aroundLeft, aroundRight) > GUTTER + 1) {
        report(child, aroundLeft, aroundRight)
        continue
      }
      const childLeft = (boxed ? 0 : aroundLeft) + px(style.paddingLeft)
      const childRight = (boxed ? 0 : aroundRight) + px(style.paddingRight)
      // Padding on one side only makes room for something, such as a list marker or an icon.
      if (isLeaf(child) && Math.min(childLeft, childRight) > GUTTER + 1) {
        report(child, childLeft, childRight)
        continue
      }
      stacked(child, childLeft, childRight)
    }
  }
  stacked(column, 0, 0)
  return [...violations]
}
