import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import type { PlanExpectation } from './plan-expectations.mts'
import { constrainsKeys } from './plan-index-condition.mts'

type IndexRead = Extract<PlanExpectation, { kind: 'boundedIndexRead' }>

function children(node: PlanNode): PlanNode[] {
  return Array.isArray(node.Plans) ? (node.Plans as PlanNode[]) : []
}

// A partitioned walk can merge ordered leaves before applying the shared limit.
function limitedScans(limit: PlanNode): PlanNode[] {
  const input = children(limit).find(child => child['Parent Relationship'] === 'Outer')
  if (!input) return []
  return input['Node Type'] === 'Merge Append' ? children(input) : [input]
}

export function assertSessionPage(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  reads: readonly PlanNode[],
  expectation: IndexRead,
): void {
  const page = expectation.sessionPage
  if (!page) throw new Error('Missing session page contract')
  const { source, updateLeaves } = page
  const pending = new Set(reads)
  if (source === 'active') {
    const limit = nodes.find(
      node =>
        node['Node Type'] === 'Limit' &&
        (!updateLeaves || node['Subplan Name'] === 'CTE active') &&
        limitedScans(node).some(scan => pending.has(scan)),
    )
    const scans = limit ? limitedScans(limit) : []
    if (
      !scans.length ||
      scans.some(
        scan =>
          !pending.delete(scan) ||
          (scan['Node Type'] !== 'Index Scan' && scan['Node Type'] !== 'Index Only Scan') ||
          !expectation.indexLeaves?.includes(String(scan['Index Name'])) ||
          scan.Filter !== undefined ||
          !constrainsKeys(scan['Index Cond'], expectation.keys) ||
          !/\bexpires_at > CURRENT_TIMESTAMP\)/u.test(String(scan['Index Cond'])),
      )
    )
      throw new Error(`${result.name} needs a limited active session range by user and expiry`)
  } else if (
    !result.query_text.includes('WITH selected AS MATERIALIZED (SELECT unnest($1::uuid[]) AS id)')
  ) {
    throw new Error(`${result.name} needs the supplied session IDs`)
  }

  if (updateLeaves) {
    // PostgreSQL prints the array made from the bounded CTE as an InitPlan output.
    const init = nodes.find(
      node =>
        node['Node Type'] === 'CTE Scan' &&
        node['CTE Name'] === source &&
        node['Parent Relationship'] === 'InitPlan',
    )
    const name = init?.['Subplan Name']
    if (
      typeof name !== 'string' ||
      !pending.size ||
      [...pending].some(
        scan =>
          scan['Node Type'] !== 'Index Scan' ||
          !updateLeaves.includes(String(scan['Index Name'])) ||
          scan['Index Cond'] !== `(id = ANY ((${name}).col1))`,
      )
    )
      throw new Error(`${result.name} needs primary key probes of the session page`)
  } else if (pending.size) throw new Error(`${result.name} has an extra session scan`)
}
