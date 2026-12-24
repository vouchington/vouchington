/**
 * The floating aside toggle covers no text or control. Runs in the browser, so it is
 * self-contained.
 */
export function readToggleOverlaps(container: Element): string[] {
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
  return violations
}
