import type { Locator } from '@playwright/test'
import { readContentInsets } from './content-insets.mts'
import { readInsetBlocks } from './inset-blocks.mts'
import { readNarrowBoxes } from './narrow-boxes.mts'
import { readPageEdges } from './page-edges.mts'
import { readStackedPadding } from './stacked-padding.mts'

// Wide enough, with the sidebar open, for the content column to reach its maximum width. That shows a
// column that stops growing too early, and a narrower block centred inside it.
export const ROUTE_SWEEP_WIDE_VIEWPORT = { width: 1760, height: 900 } as const

/** Side margins a reader can see, read from the rendered page. */
export async function readMarginViolations(main: Locator): Promise<string[]> {
  const contentInsets = await main.evaluate(readContentInsets)
  // When all of the page is inset, naming each block repeats the same defect.
  const isPageInset = contentInsets.some(violation => violation.startsWith('page content'))
  return [
    ...(await main.evaluate(readPageEdges)),
    ...contentInsets,
    ...(isPageInset ? [] : await main.evaluate(readInsetBlocks)),
    ...(await main.evaluate(readStackedPadding)),
    ...(await main.evaluate(readNarrowBoxes)),
  ]
}
