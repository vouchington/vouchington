import { isUuidPage } from './hacker-news-totals-delete.mts'
import {
  collectPlanNodes,
  type ExplainResult,
  type ExplainPlanCacheMode,
  type PlanNode,
  planNodeUsesIndex,
} from '@vouchington/explain-plan'
import { extractQueryName } from '@voucha/test-helpers/explain-analyze'
import { assertCutoffPage } from './plan-cutoff-page.mts'
import { getScenarioContract, type PlanExpectation } from './plan-expectations.mts'
import { constrainsBound } from './plan-index-condition.mts'
import { baseRelationName } from './plan-nodes.mts'

export function assertRequiredQueryNames(
  scenario: string,
  results: readonly ExplainResult[],
  modes: readonly ExplainPlanCacheMode[],
): void {
  for (const expectation of getScenarioContract(scenario).expectations) {
    if (expectation.kind !== 'boundedIndexRead') continue
    const names: string[] = [...(expectation.lookupQueries ?? [])]
    if (expectation.deleteByUuidPage) names.push(expectation.deleteByUuidPage)
    if (expectation.lockedPage) names.push(expectation.lockedPage.name)
    for (const name of names) {
      for (const mode of modes) {
        if (
          !results.some(
            result =>
              result.scenario_id === scenario &&
              (result.plan_cache_mode ?? 'auto') === mode &&
              extractQueryName(result.query_text) === name,
          )
        )
          throw new Error(`${scenario} did not capture ${name} in ${mode}`)
      }
    }
    if (expectation.ctePagedWrite?.optionalSiblingRelation) {
      for (const mode of modes) {
        if (
          !results.some(
            result =>
              result.scenario_id === scenario &&
              (result.plan_cache_mode ?? 'auto') === mode &&
              collectPlanNodes(result.plan).some(
                node => baseRelationName(node) === expectation.relation,
              ),
          )
        )
          throw new Error(`${scenario} did not capture ${expectation.relation} in ${mode}`)
      }
    }
  }
}

export function assertUuidPageDelete(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  reads: readonly PlanNode[],
  expectation: Extract<PlanExpectation, { kind: 'boundedIndexRead' }>,
): void {
  const { deleteByUuidPage, index, keys } = expectation
  // A sibling statement in the same capture must not read this relation either.
  const name = extractQueryName(result.query_text)
  const locked = expectation.lockedPage
  if (locked && name === locked.name)
    return assertCutoffPage(result.name, nodes, reads, locked.index, locked.keys, 'locked')
  const namedDelete = name === deleteByUuidPage
  if (!namedDelete && reads.length === 0) return
  const [target, scan] = reads
  const init = nodes.find(node => node['Subplan Name'] === 'InitPlan 1')
  // The ModifyTable target names the relation but does not scan it. Require the
  // sole read to seek the supplied page, never an array built from table rows.
  if (
    reads.length !== 2 ||
    target !== nodes[0] ||
    target?.['Node Type'] !== 'ModifyTable' ||
    target['Operation'] !== 'Delete' ||
    !namedDelete ||
    !isUuidPage(init, result.query_text.trimEnd(), name) ||
    keys.length !== 1 ||
    !seeksOnly(scan, index, `(${keys[0]} = ANY ((InitPlan 1).col1))`)
  )
    throw new Error(`${result.name} needs a bounded UUID page delete through ${index}`)
}

/**
 * An unfiltered read bounded by `condition` on `index`: an index scan, or a bitmap heap scan fed
 * by one bitmap index scan. Which one costs less depends on the fixture's physical row order.
 */
function seeksOnly(scan: PlanNode | undefined, index: string, condition: string): boolean {
  if (!scan || scan.Filter !== undefined) return false
  let probe: PlanNode | undefined = scan
  if (scan['Node Type'] === 'Bitmap Heap Scan') {
    const plans = scan.Plans
    if (scan['Recheck Cond'] !== condition || !Array.isArray(plans) || plans.length !== 1)
      return false
    probe = plans[0] as PlanNode
    if (probe['Node Type'] !== 'Bitmap Index Scan') return false
  } else if (scan['Node Type'] !== 'Index Scan') return false
  return planNodeUsesIndex(probe, index) && probe['Index Cond'] === condition
}

/** Require an ordered index scan directly under Limit bounded by both > and < on `keys[0]`. */
export function assertUuidRangePage(
  name: string,
  nodes: readonly PlanNode[],
  reads: readonly PlanNode[],
  expectation: Extract<PlanExpectation, { kind: 'boundedIndexRead' }>,
): void {
  const { relation, index, keys } = expectation
  const [root] = nodes
  const [scan] = reads
  const isScan = scan?.['Node Type'] === 'Index Scan' || scan?.['Node Type'] === 'Index Only Scan'
  if (
    reads.length !== 1 ||
    keys.length !== 1 ||
    root?.['Node Type'] !== 'Limit' ||
    !Array.isArray(root.Plans) ||
    root.Plans.length !== 1 ||
    root.Plans[0] !== scan ||
    !isScan ||
    !planNodeUsesIndex(scan, index) ||
    scan['Parent Relationship'] !== 'Outer' ||
    scan.Filter !== undefined ||
    !constrainsBound(scan['Index Cond'], keys[0]!, '>') ||
    !constrainsBound(scan['Index Cond'], keys[0]!, '<')
  )
    throw new Error(
      `${name} must page ${relation} directly under Limit through ${index} bounded on ${keys[0]} (> and <)`,
    )
}
