import { extractQueryName } from '@voucha/test-helpers/explain-analyze'
import type { ExplainResult, PlanNode } from '@vouchington/explain-plan'
import { baseRelationName } from './plan-nodes.mts'

export interface BoundedIndexRead {
  kind: 'boundedIndexRead'
  relation: string
  index: string
  alternateIndex?: string
  indexLeaves?: readonly string[]
  sessionPage?: { source: 'active' | 'selected'; updateLeaves?: readonly string[] }
  keyedWrite?: { name: string; operation: 'Insert' | 'Update'; plainInsert?: true }
  /** These statements must probe the index in every mode. Siblings must omit the relation. */
  lookupQueries?: readonly [string, ...string[]]
  viewerAliasWalk?: true
  deleteByUuidPage?: string
  lockedPage?: { name: string; index: string; keys: readonly string[] }
  cutoffPage?: 'first' | 'continuation' | 'locked' | 'exclusive' | 'delete'
  mergedPage?: { after: string; branches: number }
  limitedProbe?: true
  keys: readonly string[]
  /** A nonunique prefix needs a direct Limit and, for later pages, an indexed seek. */
  page?: 'first' | { after: readonly [string, ...string[]] }
}

/** Return the scans to check, or null for a verified sibling or single-row insert. */
export function indexReadsToCheck(
  result: ExplainResult,
  nodes: readonly PlanNode[],
  expectation: BoundedIndexRead,
): readonly PlanNode[] | null {
  const { relation, index } = expectation
  const reads = nodes.filter(node => baseRelationName(node) === relation)
  if (expectation.lookupQueries) {
    const name = extractQueryName(result.query_text)
    if (!name || !expectation.lookupQueries.includes(name)) {
      if (reads.length > 0) throw new Error(`${result.name} unexpectedly reads ${relation}`)
      return null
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
        (write.plainInsert
          ? target['Conflict Resolution'] !== undefined
          : !Array.isArray(arbiters) || arbiters.length !== 1 || arbiters[0] !== index) ||
        nodes.length !== 2 ||
        nodes[1]?.['Node Type'] !== 'Result' ||
        reads.length !== 1
      )
        throw new Error(`${result.name} needs a single-row insert through ${index}`)
      return null
    }
    return reads.slice(1)
  }
  return reads
}
