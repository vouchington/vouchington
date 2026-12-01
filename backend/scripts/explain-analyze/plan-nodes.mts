import {
  baseRelationName as resolvedRelationName,
  createPartitionResolver,
  sequentiallyScanned as scanned,
  type PlanNode,
} from '@vouchington/explain-plan'
import { PARTITION_POLICIES } from '@data-stores/psql/schema-growth-registry'

const resolvePartition = createPartitionResolver(PARTITION_POLICIES.keys())

/** The partitioned parent a plan node's relation belongs to, from the schema growth registry. */
export function baseRelationName(node: PlanNode): string {
  return resolvedRelationName(node, resolvePartition)
}

export function sequentiallyScanned(nodes: readonly PlanNode[], relation: string): boolean {
  return scanned(nodes, relation, resolvePartition)
}

/**
 * Plan nodes reachable from the root without entering a SubPlan or InitPlan child, which are the
 * nodes of the main row-producing walk. Accepts an EXPLAIN result's `plan` document.
 */
export function nodesOutsideSubplans(plan: unknown): PlanNode[] {
  const root = (plan as { Plan?: PlanNode } | undefined)?.Plan
  const nodes: PlanNode[] = []
  const visit = (node: PlanNode): void => {
    nodes.push(node)
    const children = Array.isArray(node.Plans) ? (node.Plans as PlanNode[]) : []
    for (const child of children) {
      const relationship = child['Parent Relationship']
      if (relationship !== 'SubPlan' && relationship !== 'InitPlan') visit(child)
    }
  }
  if (root) visit(root)
  return nodes
}
