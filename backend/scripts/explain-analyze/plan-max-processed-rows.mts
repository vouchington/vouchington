import {
  type ExplainResult,
  type PlanNode,
  planNodeUsesIndex,
  processedRows,
} from '@vouchington/explain-plan'
import { baseRelationName } from './plan-nodes.mts'
import type { PlanExpectation } from './plan-expectations.mts'

type MaxProcessedRows = Extract<PlanExpectation, { kind: 'maxProcessedRows' }>
type UsesIndexes = Extract<PlanExpectation, { kind: 'usesIndexes' }>
type BoundedIndexRead = Extract<PlanExpectation, { kind: 'boundedIndexRead' }>

/** Require every read of the relation to use the named index with an index condition. */
export function assertBoundedIndexRead(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  { relation, index }: BoundedIndexRead,
): void {
  const reads = nodes.filter(node => baseRelationName(node) === relation)
  if (
    reads.length === 0 ||
    reads.some(
      node =>
        (node['Node Type'] !== 'Index Scan' && node['Node Type'] !== 'Index Only Scan') ||
        !planNodeUsesIndex(node, index) ||
        !node['Index Cond'],
    )
  )
    throw new Error(`${result.name} must read ${relation} through constrained scans of ${index}`)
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
