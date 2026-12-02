import { type ExplainResult, type PlanNode, processedRows } from '@vouchington/explain-plan'
import { DEFAULT_MAX_SORTED_ROWS, type PlanExpectation } from './plan-expectations.mts'
import { nodesOutsideSubplans } from './plan-nodes.mts'

type MaxInputRows = Extract<PlanExpectation, { kind: 'maxInputRows' }>
type SortKey = Extract<MaxInputRows, { nodeType: 'Sort' }>['sortKey']

export function assertMaxInputRows(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  expectation: MaxInputRows,
): void {
  if (expectation.captureIndex !== undefined && result.capture_index !== expectation.captureIndex)
    return
  const total =
    expectation.nodeType === 'Sort'
      ? (expectation.ignoreSubplanSorts ? nodesOutsideSubplans(result.plan) : nodes)
          .filter(node => matchesSort(node, expectation.sortKey))
          .reduce((sum, node) => sum + sortInputRows(result.name, node), 0)
      : nodes
          .filter(node => node['Node Type'] === expectation.nodeType)
          .reduce((sum, node) => sum + processedRows(node), 0)
  if (total > expectation.max)
    throw new Error(
      `${result.name} processed ${total} ${expectation.nodeType} input rows; expected at most ${expectation.max}`,
    )
}

export function matchesSort(node: PlanNode, sortKey: SortKey): boolean {
  if (node['Node Type'] !== 'Sort' && node['Node Type'] !== 'Incremental Sort') return false
  if (!sortKey) return true
  const keys = node['Sort Key']
  const matches = Array.isArray(keys) && keys.length === 1 && keys[0] === sortKey.column
  return sortKey.mode === 'include' ? matches : !matches
}

// A top-N sort can emit fewer rows than it reads. Count only rows delivered by its outer input.
export function sortInputRows(queryName: string, node: PlanNode): number {
  if (node['Actual Loops'] === 0) return 0
  const children = Array.isArray(node.Plans) ? (node.Plans as PlanNode[]) : []
  const input = children.find(child => child['Parent Relationship'] === 'Outer')
  const rows = Number(input?.['Actual Rows']) * Number(input?.['Actual Loops'])
  if (!Number.isFinite(rows))
    throw new Error(`${queryName} must expose measured rows for the outer input of each sort`)
  return rows
}

/**
 * A Sort fails the gate for the rows it sorted, not for existing: a Sort over a few rows (a small
 * filter subplan) costs the same as no Sort, while a Sort over an unbounded set is the plan this
 * gate protects against. The bound is per Sort node.
 */
export function assertSortedRowsWithinBound(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  expectation: Extract<PlanExpectation, { kind: 'usesIndexes' }>,
): void {
  const max = expectation.maxSortedRows ?? DEFAULT_MAX_SORTED_ROWS
  for (const node of nodes) {
    if (!matchesSort(node, undefined)) continue
    const rows = sortInputRows(result.name, node)
    if (rows > max)
      throw new Error(
        `${result.name} sorted ${rows} rows in an explicit Sort; expected at most ${max}`,
      )
  }
}
