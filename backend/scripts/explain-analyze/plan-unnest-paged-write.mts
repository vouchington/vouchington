import { type ExplainResult, type PlanNode, planNodeUsesIndex } from '@vouchington/explain-plan'
import type { PlanExpectation } from './plan-expectations.mts'
import { constrainsKeys } from './plan-index-condition.mts'
import { collectSubtreeNodes, isIndexScan } from './plan-paged-write.mts'

type BoundedIndexRead = Extract<PlanExpectation, { kind: 'boundedIndexRead' }>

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
