import {
  type ExplainResult,
  type ExplainPlanCacheMode,
  type PlanNode,
  planNodeUsesIndex,
  processedRows,
} from '@vouchington/explain-plan'
import { assertViewerAliasIndexRead } from './plan-custom/topic-viewer-bounded-inputs.mts'
import { assertCutoffPage } from './plan-cutoff-page.mts'
import { baseRelationName } from './plan-nodes.mts'
import { extractQueryName } from '@voucha/test-helpers/explain-analyze'
import { getScenarioContract, type PlanExpectation } from './plan-expectations.mts'

type MaxProcessedRows = Extract<PlanExpectation, { kind: 'maxProcessedRows' }>
type UsesIndexes = Extract<PlanExpectation, { kind: 'usesIndexes' }>
type BoundedIndexRead = Extract<PlanExpectation, { kind: 'boundedIndexRead' }>

// The scenario bounds the array input. Generic plans show a bind, custom plans a
// typed array literal. An array taken from another row has no such guarantee.
const ARRAY_LOOKUP = String.raw`ANY\s*\((?:\$\d+|'\{\}'::\w+\[\])\)`
const SCALAR_LOOKUP = String.raw`\$\d+|''(?:::\w+)?|\d+|\w+\.\w+|\(InitPlan \d+\)\.col\d+`
const LOOKUP_TERM = new RegExp(
  String.raw`^\(*(?:\w+\.)?(\w+)\s*=\s*(?:${ARRAY_LOOKUP}|${SCALAR_LOOKUP})\)*$`,
  'u',
)

function constrainsKeys(condition: unknown, keys: readonly string[]): boolean {
  if (typeof condition !== 'string') return false
  // Hide literal contents before looking for conjunctions or column names.
  const terms = condition
    .replace(/'(?:[^']|'')*'/gu, literal =>
      literal.startsWith("'{") && literal.endsWith("}'") ? "'{}'" : "''",
    )
    .split(/\s+AND\s+/u)
  if (terms.some(term => /\bOR\b/u.test(term))) return false
  const constrained = new Set(terms.map(term => LOOKUP_TERM.exec(term)?.[1]))
  return keys.every(key => constrained.has(key))
}

export function assertRequiredQueryNames(
  scenario: string,
  results: readonly ExplainResult[],
  modes: readonly ExplainPlanCacheMode[],
): void {
  for (const expectation of getScenarioContract(scenario).expectations) {
    if (expectation.kind !== 'boundedIndexRead' || !expectation.deleteByUuidPage) continue
    const names = [expectation.deleteByUuidPage]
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

/** Require every read to constrain the full lookup on the named index. */
export function assertBoundedIndexRead(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  expectation: BoundedIndexRead,
): void {
  const { relation, index, alternateIndex, keys, page, mergedPage, deleteByUuidPage } = expectation
  const reads = nodes.filter(node => baseRelationName(node) === relation)
  if (expectation.viewerAliasWalk)
    return assertViewerAliasIndexRead(result, nodes, reads, relation, index)
  if (expectation.cutoffPage)
    return assertCutoffPage(result.name, nodes, reads, index, keys, expectation.cutoffPage)
  if (deleteByUuidPage) {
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
    return
  }
  if (mergedPage) {
    const merge = nodes.find(node => node['Node Type'] === 'Merge Append')
    const limits = merge?.Plans
    // PostgreSQL 18 prints the shared cursor subquery as an InitPlan output.
    const seek = /\((\w+) > \(InitPlan \d+\)\.col\d+\)/u
    if (
      reads.length !== mergedPage.branches ||
      !Array.isArray(limits) ||
      limits.length !== reads.length ||
      reads.some(scan => {
        const condition = scan['Index Cond']
        return (
          typeof condition !== 'string' ||
          scan.Filter !== undefined ||
          seek.exec(condition)?.[1] !== mergedPage.after ||
          !limits.some(
            (limit: PlanNode) =>
              limit['Node Type'] === 'Limit' &&
              Array.isArray(limit.Plans) &&
              limit.Plans.includes(scan) &&
              scan['Parent Relationship'] === 'Outer',
          )
        )
      })
    )
      throw new Error(
        `${result.name} needs ${mergedPage.branches} limited index seeks on ${mergedPage.after} under Merge Append`,
      )
  }
  if (page) {
    const [root] = nodes
    const [scan] = reads
    if (
      reads.length !== 1 ||
      root?.['Node Type'] !== 'Limit' ||
      !Array.isArray(root.Plans) ||
      root.Plans.length !== 1 ||
      root.Plans[0] !== scan
    )
      throw new Error(`${result.name} must read ${relation} directly under Limit through ${index}`)
    if (page !== 'first') {
      const condition = scan?.['Index Cond']
      const seek = `ROW(${page.after.join(', ')}) > ROW(`
      if (typeof condition !== 'string' || !condition.includes(seek))
        throw new Error(
          `${result.name} needs a cursor seek on ${index} by ${page.after.join(', ')}`,
        )
    }
  }
  if (
    reads.length === 0 ||
    reads.some(
      node =>
        (node['Node Type'] !== 'Index Scan' && node['Node Type'] !== 'Index Only Scan') ||
        (!planNodeUsesIndex(node, index) &&
          !(alternateIndex && planNodeUsesIndex(node, alternateIndex))) ||
        !constrainsKeys(node['Index Cond'], keys),
    )
  )
    throw new Error(
      `${result.name} must read ${relation} through scans of ${alternateIndex ? `${index} or ${alternateIndex}` : index} constrained by ${keys.join(', ')}`,
    )
}

/** Caps the rows read from one relation, optionally only in the capture at `captureIndex`. */
export function assertMaxProcessedRows(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  expectation: MaxProcessedRows,
): void {
  if (expectation.captureIndex !== undefined && result.capture_index !== expectation.captureIndex)
    return
  const modeMax = expectation.maxByPlanCacheMode?.[result.plan_cache_mode ?? 'auto']
  const max = Math.min(expectation.max, modeMax ?? expectation.max)
  const total = nodes
    .filter(node => baseRelationName(node) === expectation.relation)
    .reduce((sum, node) => sum + processedRows(node), 0)
  if (total > max)
    throw new Error(
      `${result.name} processed ${total} rows from ${expectation.relation}; expected at most ${max}`,
    )
}

export function assertMaxIndexRows(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  { indexes, maxRows }: UsesIndexes,
): void {
  if (maxRows === undefined) return
  const rows = nodes
    .filter(node => indexes.some(index => planNodeUsesIndex(node, index)))
    .reduce((sum, node) => sum + processedRows(node), 0)
  if (rows > maxRows)
    throw new Error(
      `${result.name} processed ${rows} rows on ${indexes.join(', ')}; expected at most ${maxRows}`,
    )
}
