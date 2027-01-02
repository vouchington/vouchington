/**
 * Every control beside a search field is as tall as the field. Runs in the browser, so it is
 * self-contained.
 */
export function readControlHeights(container: Element): string[] {
  const FIELD = '[data-pw="search-input-shell"]'
  // A checkbox filter draws its box on the label around the checkbox.
  const CONTROLS = 'button, select, [role="combobox"], [data-label]'
  const shown = (element: Element) => {
    const box = element.getBoundingClientRect()
    return (
      box.width > 1 &&
      box.height > 1 &&
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
  }
  const name = (element: Element) => {
    const id =
      element.getAttribute('data-pw') ?? element.querySelector('[data-pw]')?.getAttribute('data-pw')
    return id ? `[data-pw=${id}]` : element.tagName.toLowerCase()
  }
  const skipped = `${FIELD}, aside, [role="dialog"], [data-pw="aside-toggle-button"]`
  const controls = [...container.querySelectorAll(CONTROLS)].filter(
    element =>
      shown(element) && !element.closest(skipped) && !element.parentElement?.closest(CONTROLS),
  )
  const violations = new Set<string>()
  for (const field of [...container.querySelectorAll(FIELD)].filter(shown)) {
    const row = field.getBoundingClientRect()
    const middle = (row.top + row.bottom) / 2
    for (const control of controls) {
      const box = control.getBoundingClientRect()
      if (box.top > middle || box.bottom < middle) continue
      if (Math.abs(box.height - row.height) <= 1) continue
      violations.add(
        `${name(control)} is ${Math.round(box.height)}px high beside a ${Math.round(row.height)}px search field`,
      )
    }
  }
  return [...violations]
}
