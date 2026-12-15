import { extractQueryName } from '@voucha/test-helpers/explain-analyze'
import { planNodeUsesIndex, type ExplainResult, type PlanNode } from '@vouchington/explain-plan'
import { baseRelationName } from './plan-nodes.mts'
import { constrainsBound, constrainsKeys } from './plan-index-condition.mts'

export const imageIdRead = {
  kind: 'boundedIndexRead',
  relation: 'images',
  index: 'images_pkey',
  keys: ['id'],
} as const

export interface BoundedIndexRead {
  kind: 'boundedIndexRead'
  relation: string
  index: string
  alternateIndex?: string
  indexLeaves?: readonly string[]
  sessionPage?: { source: 'active' | 'selected'; updateLeaves?: readonly string[] }
  keyedWrite?: {
    name: string
    operation: 'Insert' | 'Update' | 'InsertFromOwner'
    plainInsert?: true
    nestedUpdate?: true
  }
  /** These statements must probe the index in every mode. Siblings must omit the relation. */
  lookupQueries?: readonly [string, ...string[]]
  captureIndex?: number
  viewerAliasWalk?: true
  deleteByUuidPage?: string
  lockedPage?: { name: string; index: string; keys: readonly string[] }
  cutoffPage?: 'first' | 'continuation' | 'locked' | 'exclusive' | 'delete' | 'window' | 'forward'
  mergedPage?: { after: string; branches: number }
  limitedProbe?: true
  /** A full refresh can enumerate candidates once, then probe each candidate's indexed prefix. */
  rangeProbe?: { upperBoundKey: string; allowSinglePassScan?: true }
  uuidRangePage?: true
  ctePagedWrite?: {
    cte: string
    operation: 'Update' | 'Delete'
    targetIndex: string
    targetIndexes?: readonly string[]
    targetKey: string
    candidateBound: 'eq' | 'lt'
    optionalSiblingRelation?: boolean
  }
  unnestPagedWrite?: { operation: 'Update' | 'Delete' }
  keys: readonly string[]
  /** A nonunique prefix needs a direct Limit and, for later pages, an indexed seek. */
  page?: 'first' | { after: readonly [string, ...string[]] }
}

export function assertBoundedRangeProbe(
  name: string,
  reads: readonly PlanNode[],
  { relation, index, keys }: BoundedIndexRead,
  { upperBoundKey, allowSinglePassScan }: NonNullable<BoundedIndexRead['rangeProbe']>,
): void {
  const scans = reads.filter(node => node['Node Type'] === 'Seq Scan')
  const probes = reads.filter(node => node['Node Type'] !== 'Seq Scan')
  if (
    scans.length > (allowSinglePassScan ? 1 : 0) ||
    scans.some(node => node['Actual Loops'] !== 1) ||
    probes.length === 0 ||
    probes.some(node => {
      const scan =
        node['Node Type'] === 'Bitmap Heap Scan' &&
        node['Lossy Heap Blocks'] === 0 &&
        Array.isArray(node.Plans) &&
        node.Plans.length === 1
          ? (node.Plans[0] as PlanNode)
          : node
      return (
        !scan ||
        (scan['Node Type'] !== 'Index Scan' &&
          scan['Node Type'] !== 'Index Only Scan' &&
          scan['Node Type'] !== 'Bitmap Index Scan') ||
        !planNodeUsesIndex(scan, index) ||
        !constrainsKeys(scan['Index Cond'], keys) ||
        !constrainsBound(scan['Index Cond'], upperBoundKey, '<=') ||
        !(Number(scan['Actual Loops']) > 0)
      )
    })
  ) {
    throw new Error(
      `${name} must probe ${relation} through ${index} constrained by ${keys.join(', ')} and an indexed ${upperBoundKey} upper bound, with at most one candidate scan`,
    )
  }
}

export function assertBoundedIndexReadContract(
  id: string,
  expectation: BoundedIndexRead,
  relationCaps: ReadonlySet<string>,
  expectations: readonly { kind: string; relation?: string; captureIndex?: number }[],
): void {
  const hasScopedCap =
    expectation.captureIndex !== undefined &&
    expectation.lookupQueries?.length === 1 &&
    expectations.some(
      cap =>
        cap.kind === 'maxProcessedRows' &&
        cap.relation === expectation.relation &&
        cap.captureIndex === expectation.captureIndex,
    )
  if (
    !expectation.index.trim() ||
    expectation.keys.length === 0 ||
    expectation.keys.some(key => !/^[a-z_][a-z0-9_]*$/.test(key)) ||
    (!relationCaps.has(expectation.relation) && !hasScopedCap)
  )
    throw new Error(
      `${id} needs a named index, lookup keys and an unscoped maxProcessedRows cap for ${expectation.relation}`,
    )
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
    const fromOwner = write.operation === 'InsertFromOwner'
    // A data-modifying CTE can update a different relation from the statement root.
    const target = write.operation === 'Update' && write.nestedUpdate ? reads[0] : nodes[0]
    if (
      target?.['Node Type'] !== 'ModifyTable' ||
      target !== reads[0] ||
      target['Operation'] !== (fromOwner ? 'Insert' : write.operation)
    )
      throw new Error(`${result.name} expected ${write.operation} on ${relation}`)
    // INSERT ... SELECT reads the active owner by unique ID. The image is only a target.
    if (fromOwner) {
      const source = nodes[1]
      if (
        reads.length !== 1 ||
        nodes.length !== 2 ||
        source?.['Relation Name'] !== 'users' ||
        (source['Node Type'] !== 'Index Scan' && source['Node Type'] !== 'Index Only Scan') ||
        typeof source['Index Cond'] !== 'string' ||
        !/^\(id = (?:\$\d+|'[0-9a-f-]+'::uuid)\)$/u.test(source['Index Cond'])
      )
        throw new Error(`${result.name} needs a single owner lookup to insert into ${relation}`)
      return null
    }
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
