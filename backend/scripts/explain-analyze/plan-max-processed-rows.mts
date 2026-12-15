import { extractQueryName } from '@voucha/test-helpers/explain-analyze'
import {
  type ExplainResult,
  type PlanNode,
  planNodeUsesIndex,
  processedRows,
} from '@vouchington/explain-plan'
import { assertViewerAliasIndexRead } from './plan-custom/topic-viewer-bounded-inputs.mts'
import { assertCutoffPage } from './plan-cutoff-page.mts'
import { constrainsKeys } from './plan-index-condition.mts'
import { baseRelationName } from './plan-nodes.mts'
import { assertLimitedProbeRead } from './plan-limited-probe.mts'
import { assertUuidPageDelete } from './plan-uuid-page-delete.mts'
import type { PlanExpectation } from './plan-expectations.mts'

type MaxProcessedRows = Extract<PlanExpectation, { kind: 'maxProcessedRows' }>
type UsesIndexes = Extract<PlanExpectation, { kind: 'usesIndexes' }>
type BoundedIndexRead = Extract<PlanExpectation, { kind: 'boundedIndexRead' }>

/** Require every read to constrain the full lookup on the named index. */
export function assertBoundedIndexRead(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  expectation: BoundedIndexRead,
): void {
  const { relation, index, alternateIndex, keys, page, mergedPage, deleteByUuidPage } = expectation
  let reads = nodes.filter(node => baseRelationName(node) === relation)
  if (expectation.lookupQueries) {
    const name = extractQueryName(result.query_text)
    if (!name || !expectation.lookupQueries.includes(name)) {
      if (reads.length > 0) throw new Error(`${result.name} unexpectedly reads ${relation}`)
      return
    }
  }
  const write = expectation.keyedWrite
  if (write && extractQueryName(result.query_text) === write.name) {
    const target = nodes[0]
    if (
      target?.['Node Type'] !== 'ModifyTable' ||
      target !== reads[0] ||
      target['Operation'] !== write.operation
    )
      throw new Error(`${result.name} expected ${write.operation} on ${relation}`)
    // A single VALUES row probes the conflict arbiter internally. UPDATE exposes its scan.
    if (write.operation === 'Insert') {
      const arbiters = target['Conflict Arbiter Indexes']
      if (
        !Array.isArray(arbiters) ||
        arbiters.length !== 1 ||
        arbiters[0] !== index ||
        nodes.length !== 2 ||
        nodes[1]?.['Node Type'] !== 'Result' ||
        reads.length !== 1
      )
        throw new Error(`${result.name} needs a single-row insert through ${index}`)
      return
    }
    reads = reads.slice(1)
  }
  if (expectation.viewerAliasWalk)
    return assertViewerAliasIndexRead(result, nodes, reads, relation, index)
  if (expectation.cutoffPage)
    return assertCutoffPage(result.name, nodes, reads, index, keys, expectation.cutoffPage)
  if (deleteByUuidPage) return assertUuidPageDelete(result, nodes, reads, expectation)
  if (expectation.limitedProbe)
    return assertLimitedProbeRead(result.name, nodes, reads, relation, index, keys)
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
