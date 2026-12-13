import { type PlanNode, planNodeUsesIndex } from '@vouchington/explain-plan'
import type { PlanExpectation } from './plan-expectations.mts'

type CutoffPage = NonNullable<Extract<PlanExpectation, { kind: 'boundedIndexRead' }>['cutoffPage']>

/** The cutoff and any continuation must bound the ordered scan before a row is visited. */
export function assertCutoffPage(
  name: string,
  nodes: readonly PlanNode[],
  reads: readonly PlanNode[],
  index: string,
  keys: readonly string[],
  cutoffPage: CutoffPage,
): void {
  const [root, lock] = nodes
  const [scan] = reads
  const locked = cutoffPage === 'locked'
  const condition = scan?.['Index Cond']
  // Normalize the timestamp and UUID literals in custom plans and binds in generic plans.
  const normalized =
    typeof condition === 'string'
      ? condition.replace(/'[^']*'::(?:timestamp with time zone|uuid)|\$\d+/gu, '?')
      : ''
  const cutoff = `(${keys[0]} ${locked ? '<' : '<='} ?)`
  const expected =
    cutoffPage === 'continuation' ? `(${cutoff} AND (ROW(${keys.join(', ')}) > ROW(?, ?)))` : cutoff
  if (
    reads.length !== 1 ||
    nodes.length !== (locked ? 3 : 2) ||
    scan?.['Parent Relationship'] !== 'Outer' ||
    (locked && lock?.['Parent Relationship'] !== 'Outer') ||
    root?.['Node Type'] !== 'Limit' ||
    (locked && lock?.['Node Type'] !== 'LockRows') ||
    (scan?.['Node Type'] !== 'Index Scan' && scan?.['Node Type'] !== 'Index Only Scan') ||
    !planNodeUsesIndex(scan, index) ||
    scan.Filter !== undefined ||
    normalized !== expected
  )
    throw new Error(`${name} needs a limited ${cutoffPage} seek through ${index} with ${expected}`)
}
