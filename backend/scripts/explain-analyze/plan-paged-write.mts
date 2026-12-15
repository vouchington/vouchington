import { type ExplainResult, type PlanNode, planNodeUsesIndex } from '@vouchington/explain-plan'
import type { PlanExpectation } from './plan-expectations.mts'
import { constrainsBound, constrainsKeys, extractAnyInitPlan } from './plan-index-condition.mts'

type BoundedIndexRead = Extract<PlanExpectation, { kind: 'boundedIndexRead' }>

function isIndexScan(node: PlanNode | undefined): node is PlanNode {
  return node?.['Node Type'] === 'Index Scan' || node?.['Node Type'] === 'Index Only Scan'
}

function collectSubtreeNodes(root: PlanNode): PlanNode[] {
  const collected: PlanNode[] = []
  const stack: PlanNode[] = [root]
  while (stack.length > 0) {
    const node = stack.pop()!
    collected.push(node)
    if (Array.isArray(node.Plans)) {
      for (let i = node.Plans.length - 1; i >= 0; i -= 1) {
        stack.push(node.Plans[i] as PlanNode)
      }
    }
  }
  return collected
}

/**
 * Require a CTE page (Limit directly over an ordered index scan) feeding a ModifyTable
 * whose target scan seeks the target index by `= ANY ((InitPlan N).col1)`.
 */
export function assertCtePagedWrite(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  reads: readonly PlanNode[],
  expectation: BoundedIndexRead,
): void {
  const spec = expectation.ctePagedWrite
  if (!spec) throw new Error('Missing ctePagedWrite contract')
  if (spec.optionalSiblingRelation && reads.length === 0) return

  const [target, candidateScan, targetScan] = reads
  if (
    reads.length !== 3 ||
    nodes[0]?.['Node Type'] !== 'ModifyTable' ||
    target !== nodes[0] ||
    nodes[0]['Operation'] !== spec.operation
  )
    throw new Error(`${result.name} needs a CTE-paged ${spec.operation} on ${expectation.relation}`)

  const targetIndexes = spec.targetIndexes ?? [spec.targetIndex]
  const initName = isIndexScan(targetScan)
    ? extractAnyInitPlan(targetScan['Index Cond'], spec.targetKey)
    : null
  const initNode =
    typeof initName === 'string'
      ? nodes.find(
          node => node['Subplan Name'] === initName && node['Parent Relationship'] === 'InitPlan',
        )
      : undefined
  if (
    !isIndexScan(targetScan) ||
    !targetIndexes.some(idx => planNodeUsesIndex(targetScan, idx)) ||
    !initNode
  )
    throw new Error(
      `${result.name} must probe ${expectation.relation} through ${targetIndexes.join(' or ')} using CTE ${spec.cte}`,
    )

  const candidateRoot =
    initNode['Node Type'] === 'CTE Scan' && initNode['CTE Name'] === spec.cte
      ? nodes.find(node => node['Subplan Name'] === `CTE ${spec.cte}`)
      : initNode['Node Type'] === 'Limit'
        ? initNode
        : undefined
  if (!candidateRoot)
    throw new Error(`${result.name} is missing CTE ${spec.cte} for ${expectation.relation}`)

  const cteNodes = collectSubtreeNodes(candidateRoot)
  const limitNode = cteNodes.find(
    node =>
      node['Node Type'] === 'Limit' &&
      Array.isArray(node.Plans) &&
      node.Plans.some(
        (child: PlanNode) => child === candidateScan && child['Parent Relationship'] === 'Outer',
      ),
  )
  const badCteNode = cteNodes.some(
    node =>
      node['Node Type'] === 'Sort' ||
      node['Node Type'] === 'Seq Scan' ||
      node['Node Type'] === 'Bitmap Heap Scan',
  )
  const candidateBoundOk =
    spec.candidateBound === 'eq'
      ? constrainsKeys(candidateScan?.['Index Cond'], expectation.keys)
      : expectation.keys.length === 1 &&
        constrainsBound(candidateScan?.['Index Cond'], expectation.keys[0]!, '<')

  if (
    !limitNode ||
    badCteNode ||
    !isIndexScan(candidateScan) ||
    !planNodeUsesIndex(candidateScan, expectation.index) ||
    candidateScan.Filter !== undefined ||
    !candidateBoundOk
  )
    throw new Error(
      `${result.name} must bound CTE ${spec.cte} on ${expectation.relation} through ${expectation.index} under Limit`,
    )
}

/**
 * Require a ModifyTable whose target scan seeks `expectation.index` on `expectation.keys`
 * inside a Nested Loop joined against a bounded `Limit -> Function Scan (unnest)` outer input.
 */
export function assertUnnestPagedWrite(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  reads: readonly PlanNode[],
  expectation: BoundedIndexRead,
): void {
  const spec = expectation.unnestPagedWrite
  if (!spec) throw new Error('Missing unnestPagedWrite contract')
  if (
    expectation.captureIndex !== undefined &&
    result.capture_index !== undefined &&
    result.capture_index !== expectation.captureIndex
  )
    throw new Error(
      `${result.name} touched ${expectation.relation} at capture_index ${result.capture_index}, expected ${expectation.captureIndex}`,
    )

  const [target, targetScan] = reads
  if (
    reads.length !== 2 ||
    expectation.keys.length !== 1 ||
    nodes[0]?.['Node Type'] !== 'ModifyTable' ||
    target !== nodes[0] ||
    nodes[0]['Operation'] !== spec.operation
  )
    throw new Error(
      `${result.name} needs an unnest-paged ${spec.operation} on ${expectation.relation}`,
    )

  const join =
    Array.isArray(target.Plans) && target.Plans.length === 1
      ? (target.Plans[0] as PlanNode)
      : undefined
  const joinPlans =
    join?.['Node Type'] === 'Nested Loop' && Array.isArray(join.Plans) && join.Plans.length === 2
      ? (join.Plans as PlanNode[])
      : []
  const outer = joinPlans.find(node => node['Parent Relationship'] === 'Outer')
  const inner = joinPlans.find(node => node['Parent Relationship'] === 'Inner')
  const allowedOuterTypes = new Set([
    'Aggregate',
    'HashAggregate',
    'Unique',
    'Subquery Scan',
    'Limit',
    'Function Scan',
  ])
  const outerNodes = outer ? collectSubtreeNodes(outer) : []
  const outerShapeOk =
    outerNodes.length > 0 &&
    outerNodes.every(node => allowedOuterTypes.has(String(node['Node Type']))) &&
    outerNodes.some(
      node =>
        node['Node Type'] === 'Limit' &&
        Array.isArray(node.Plans) &&
        node.Plans.some(
          (child: PlanNode) =>
            child['Parent Relationship'] === 'Outer' &&
            child['Node Type'] === 'Function Scan' &&
            child['Function Name'] === 'unnest',
        ),
    )

  if (
    inner !== targetScan ||
    !isIndexScan(targetScan) ||
    !planNodeUsesIndex(targetScan, expectation.index) ||
    !constrainsKeys(targetScan['Index Cond'], expectation.keys) ||
    !outerShapeOk
  )
    throw new Error(
      `${result.name} must update ${expectation.relation} through ${expectation.index} from a bounded unnest Nested Loop`,
    )
}
