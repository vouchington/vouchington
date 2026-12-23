export const FIELD = 'input:not(:disabled), textarea:not(:disabled), button:not(:disabled)'
// Never the button that confirms a removal: one more Enter would remove a row nobody chose.
export const BUTTON = 'button:not(:disabled):not([data-focus-confirm])'
export const CONFIRM = '[data-focus-confirm]'
const RETURN = '[data-focus-return]:not(:disabled)'

/**
 * Remembers the focused button outside the rows. When it is gone and nothing else has the focus, moves
 * the focus to what replaced it. Returns the button to remember.
 */
export function followOutsideButton(
  container: HTMLElement,
  last: Element | null,
  rowsBefore: string[],
) {
  const focused = document.activeElement
  if (focused && focused !== document.body) {
    const isOutside = focused.matches('button') && !focused.closest('[data-focus-row]')
    return isOutside && container.contains(focused) ? focused : null
  }
  if (!last || last.isConnected) return last
  const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-focus-row]'))
  // Without a new row, the last one is nearest to where the button was.
  const row =
    rows.find(({ dataset }) => !rowsBefore.includes(dataset.focusRow ?? '')) ?? rows.at(-1)
  const target = row
    ? (findTarget(row, BUTTON) ?? row)
    : container.querySelector<HTMLElement>('[data-focus-fallback]:not(:disabled)')
  target?.focus()
  return target ? null : last
}

/** The element to focus in a row: the marked one, else the wanted one, else any button. */
export function findTarget(row: HTMLElement, selector: string) {
  if (row.matches(RETURN)) return row
  return (
    (selector === BUTTON && row.querySelector<HTMLElement>(RETURN)) ||
    row.querySelector<HTMLElement>(selector) ||
    row.querySelector<HTMLElement>(BUTTON)
  )
}
