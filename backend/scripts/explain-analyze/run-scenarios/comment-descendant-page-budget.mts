import { collectPlanNodes, processedRows } from '@vouchington/explain-plan'
import { getResults } from '../run-support.mts'
import { baseRelationName } from '../plan-nodes.mts'
import {
  getCommentDescendantReadLimits,
  getCommentLookDownLimits,
} from '@services/comments/placeholder-config'

const HEAD_PAGE_LIMIT = 100

export const COMMENT_DESCENDANT_QUERY_ANNOTATIONS = ['getVisibleCommentDescendantIdsPage'] as const

export function getCommentDescendantPlanReadBudget(): {
  heads: number
  frontier: number
  boundary: number
  page: number
} {
  const limits = getCommentDescendantReadLimits()
  const heads = Math.min(HEAD_PAGE_LIMIT, limits.maxHeads) + 2 // page sentinel and authorized root
  const frontier = limits.maxRows
  // At most one boundary per inspected head or raw child, each using the configured look-down cap.
  const boundary = (limits.maxHeads + limits.maxRows) * getCommentLookDownLimits().maxRows
  return { heads, frontier, boundary, page: heads + frontier + boundary }
}

export function assertPageSize(
  page: { results: readonly string[] },
  max: number,
  label: string,
): void {
  if (page.results.length > max)
    throw new Error(`${label} returned ${page.results.length} rows; expected at most ${max}`)
}

export function assertExactIds(
  actual: readonly string[],
  expected: readonly string[],
  label: string,
): void {
  const actualIds = [...actual].toSorted()
  const expectedIds = [...expected].toSorted()
  if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds))
    throw new Error(`${label} returned a different set of comment ids than its fixture`)
}

export function assertScenarioReadBudget(id: string, maxPageRows: number): void {
  const results = getResults().filter(result => result.scenario_id === id)
  const budget = getCommentDescendantPlanReadBudget()
  const modes = new Map<string, typeof results>()
  for (const result of results) {
    const mode = result.plan_cache_mode ?? 'auto'
    modes.set(mode, [...(modes.get(mode) ?? []), result])
  }
  if (modes.size === 0) throw new Error(`${id} captured no service plans to budget`)
  for (const [mode, plans] of modes) {
    const queryCount = new Set(plans.map(result => result.capture_index)).size
    if (queryCount !== 1)
      throw new Error(`${id} submitted ${queryCount} service queries in ${mode}; expected 1`)
    let pageRows = 0
    let pageBitmapRows = 0
    for (const result of plans) {
      if (!result.name.startsWith(COMMENT_DESCENDANT_QUERY_ANNOTATIONS[0]))
        throw new Error(`${id} captured unexpected descendant query ${result.name}`)
      const nodes = collectPlanNodes(result.plan)
      const rows = nodes
        .filter(node => baseRelationName(node) === 'posts')
        .reduce((sum, node) => sum + processedRows(node), 0)
      pageRows += rows
      const bitmapRows = nodes
        .filter(node => node['Node Type'] === 'Bitmap Index Scan')
        .reduce((sum, node) => sum + processedRows(node), 0)
      pageBitmapRows += bitmapRows
    }
    const pageBudget = Math.min(maxPageRows, budget.page)
    if (pageRows > pageBudget)
      throw new Error(
        `${id} processed ${pageRows} post rows across ${queryCount} queries in ${mode}; expected at most ${pageBudget}`,
      )
    if (pageBitmapRows > pageBudget)
      throw new Error(
        `${id} processed ${pageBitmapRows} bitmap index rows across ${queryCount} queries in ${mode}; expected at most ${pageBudget}`,
      )
  }
}
