import {
  collectPlanNodes,
  type ExplainResult,
  getExplainResultIdentity,
  type PlanNode,
} from '@vouchington/explain-plan'
import { parentRelationName } from './plan-analysis-options.mts'
import { planRoot } from './plan-work.mts'
import { PLAN_WORK_BOUNDS } from './plan-work-bounds.mts'
import type { ProbedExplainResult } from './seq-scan-ties.mts'

const LARGE_SCAN_ROWS = 10_000
const LARGE_OPERATOR_INPUT = 25_000
const SELECTIVE_SCAN_RATIO = 20
const OPERATOR_TO_OUTPUT_RATIO = 100

function rowsPerLoop(node: PlanNode): number {
  return Number(node['Actual Rows'] ?? 0)
}

function selectiveScanRows(node: PlanNode): number | undefined {
  if (node['Node Type'] !== 'Seq Scan' || !node['Actual Loops']) return undefined
  const returned = rowsPerLoop(node)
  const discarded = Number(node['Rows Removed by Filter'] ?? 0)
  const scanned = returned + discarded
  if (scanned < LARGE_SCAN_ROWS || discarded < SELECTIVE_SCAN_RATIO * returned) return undefined
  return scanned
}

export function getSelectiveScanRelations(result: ExplainResult): string[] {
  return collectPlanNodes(result.plan).flatMap(node => {
    const relation = node['Relation Name']
    return typeof relation === 'string' && selectiveScanRows(node) !== undefined
      ? [parentRelationName(relation)]
      : []
  })
}

function outerInput(node: PlanNode): PlanNode | undefined {
  const children = Array.isArray(node.Plans) ? (node.Plans as PlanNode[]) : []
  return children.find(child => child['Parent Relationship'] === 'Outer')
}

function scanFindings(
  result: ProbedExplainResult,
  nodes: readonly PlanNode[],
): Map<string, number> {
  const cost = Number(planRoot(result)['Total Cost'] ?? 0)
  const alternative = result.no_seq_scan_total_cost
  const findings = new Map<string, number>()
  // Regular-seed custom plans can switch paths with a probe at 2.07× the chosen cost.
  if (alternative !== undefined && alternative >= cost / 2 && alternative <= cost * 3)
    return findings

  for (const node of nodes) {
    const name = node['Relation Name']
    const scanned = selectiveScanRows(node)
    if (typeof name !== 'string' || scanned === undefined) continue
    const relation = parentRelationName(name)
    const key = `scanned:${relation}`
    findings.set(key, Math.max(findings.get(key) ?? 0, scanned))
  }
  return findings
}

function operatorFindings(result: ExplainResult, nodes: readonly PlanNode[]): Map<string, number> {
  const root = planRoot(result)
  const output = Math.max(1, rowsPerLoop(root))
  const minimumInput = Math.max(LARGE_OPERATOR_INPUT, output * OPERATOR_TO_OUTPUT_RATIO)
  const findings = new Map<string, number>()
  for (const node of nodes) {
    const type = node['Node Type']
    const operation =
      type === 'Sort'
        ? 'sorted'
        : type === 'Hash' || (type === 'Aggregate' && node.Strategy === 'Hashed')
          ? 'hashed'
          : undefined
    if (!operation || !node['Actual Loops']) continue
    const input = outerInput(node)
    if (!input || rowsPerLoop(input) < minimumInput) continue
    for (const scan of collectPlanNodes({ Plan: input })) {
      const relation = scan['Relation Name']
      const scanType = scan['Node Type']
      const readsRelation =
        scanType === 'Seq Scan' ||
        ((scanType === 'Index Scan' || scanType === 'Index Only Scan') && !scan['Index Cond'])
      if (
        typeof relation !== 'string' ||
        !scan['Actual Loops'] ||
        !readsRelation ||
        rowsPerLoop(scan) < minimumInput ||
        rowsPerLoop(scan) < rowsPerLoop(input) * 0.9
      )
        continue
      const key = `${operation}:${parentRelationName(relation)}`
      findings.set(key, Math.max(findings.get(key) ?? 0, rowsPerLoop(input)))
    }
  }
  return findings
}

function findExcessivePlanWork(result: ExplainResult): Map<string, number> {
  const nodes = collectPlanNodes(result.plan)
  const bounds = PLAN_WORK_BOUNDS[getExplainResultIdentity(result)]
  const work = new Map([...scanFindings(result, nodes), ...operatorFindings(result, nodes)])
  for (const [key, rows] of work) {
    if (rows <= (bounds?.[key] ?? 0)) work.delete(key)
  }
  return work
}

export function assertNoExcessivePlanWork(
  results: readonly ExplainResult[],
  repeatedResults: readonly ExplainResult[],
): void {
  const repeated = new Map(
    repeatedResults.map(result => [
      getExplainResultIdentity(result),
      findExcessivePlanWork(result),
    ]),
  )
  const failures = results.flatMap(result => {
    const identity = getExplainResultIdentity(result)
    const second = repeated.get(identity)
    return [...findExcessivePlanWork(result)].flatMap(([finding, firstRows]) => {
      const repeatedRows = second?.get(finding)
      return repeatedRows === undefined
        ? []
        : [`${identity} ${finding} (${firstRows} and ${repeatedRows} rows per execution)`]
    })
  })
  if (failures.length) throw new Error(`EXPLAIN found excessive plan work:\n${failures.join('\n')}`)
}
