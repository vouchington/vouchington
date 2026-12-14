import { type PlanNode, planNodeUsesIndex } from '@vouchington/explain-plan'
import { constrainsKeys } from './plan-index-condition.mts'

/**
 * Require one ordered index probe directly under Limit (such as a LATERAL LIMIT 1 lookup)
 * with no Sort or residual Filter, so per-parent work stays O(1) as child history grows.
 */
export function assertLimitedProbeRead(
  name: string,
  nodes: readonly PlanNode[],
  reads: readonly PlanNode[],
  relation: string,
  index: string,
  keys: readonly string[],
): void {
  const [scan] = reads
  const limit = nodes.find(
    node =>
      node['Node Type'] === 'Limit' &&
      Array.isArray(node.Plans) &&
      node.Plans.length === 1 &&
      node.Plans[0] === scan,
  )
  if (
    reads.length !== 1 ||
    !limit ||
    (scan?.['Node Type'] !== 'Index Scan' && scan?.['Node Type'] !== 'Index Only Scan') ||
    !planNodeUsesIndex(scan, index) ||
    scan['Parent Relationship'] !== 'Outer' ||
    scan.Filter !== undefined ||
    !constrainsKeys(scan['Index Cond'], keys)
  )
    throw new Error(
      `${name} must probe ${relation} through ${index} directly under Limit constrained by ${keys.join(', ')}`,
    )
}
