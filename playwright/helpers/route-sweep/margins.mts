import type { Locator } from '@playwright/test'
import { readContentInsets } from './content-insets.mts'
import { readPageEdges } from './page-edges.mts'
import { readStackedPadding } from './stacked-padding.mts'

// Wide enough, with the sidebar open, for the content column to reach its maximum width. That shows a
// column that stops growing too early, and a narrower block centred inside it.
export const ROUTE_SWEEP_WIDE_VIEWPORT = { width: 1760, height: 900 } as const

/** Side margins a reader can see, read from the rendered page. */
export async function readMarginViolations(main: Locator): Promise<string[]> {
  return [
    ...(await main.evaluate(readPageEdges)),
    ...(await main.evaluate(readContentInsets)),
    ...(await main.evaluate(readStackedPadding)),
  ]
}
