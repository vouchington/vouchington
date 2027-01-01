import type { Locator } from '@playwright/test'
import { readContentInsets } from './content-insets.mts'
import { readPageEdges } from './page-edges.mts'
import { readStackedPadding } from './stacked-padding.mts'

// Wide enough to show a content column that stops growing before its 16px margins do.
export const ROUTE_SWEEP_WIDE_VIEWPORT = { width: 1512, height: 900 } as const

/** Side margins a reader can see, read from the rendered page. */
export async function readMarginViolations(main: Locator): Promise<string[]> {
  return [
    ...(await main.evaluate(readPageEdges)),
    ...(await main.evaluate(readContentInsets)),
    ...(await main.evaluate(readStackedPadding)),
  ]
}
