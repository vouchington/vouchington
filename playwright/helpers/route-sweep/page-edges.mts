/**
 * Page edges and the aside gap. Runs in the browser, so it is self-contained.
 *
 * - The content column has the same space to its left and right inside `main`: 16px until the
 *   column reaches its maximum width.
 * - The aside sits 16px from the content and ends where the content column ends.
 */
export function readPageEdges(main: Element): string[] {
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
  return violations
}
