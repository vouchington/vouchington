import {
  type ExplainResult,
  type ExplainPlanCacheMode,
  type PlanNode,
  planNodeUsesIndex,
} from '@vouchington/explain-plan'
import { extractQueryName } from '@voucha/test-helpers/explain-analyze'
import { assertCutoffPage } from './plan-cutoff-page.mts'
import { getScenarioContract, type PlanExpectation } from './plan-expectations.mts'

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
    init?.['Node Type'] !== 'Result' ||
    init.Plans !== undefined ||
    !namedDelete ||
    !result.query_text.trimEnd().endsWith('ANY((SELECT $1::uuid[])::uuid[])') ||
    keys.length !== 1 ||
    scan?.['Node Type'] !== 'Index Scan' ||
    !planNodeUsesIndex(scan, index) ||
    scan['Index Cond'] !== `(${keys[0]} = ANY ((InitPlan 1).col1))`
  )
    throw new Error(`${result.name} needs a bounded UUID page delete through ${index}`)
}
