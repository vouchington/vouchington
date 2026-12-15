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
  if (cutoffPage === 'delete') {
    const [target, page, lookup] = reads
    const limit = nodes.find(node => node['Subplan Name'] === 'InitPlan 1')
    const condition = lookup?.['Index Cond']
    if (
      reads.length !== 3 ||
      target !== nodes[0] ||
      target?.['Node Type'] !== 'ModifyTable' ||
      target.Operation !== 'Delete' ||
      !limit ||
      !page ||
      !Array.isArray(limit.Plans) ||
      limit.Plans.length !== 1 ||
      limit.Plans[0] !== page ||
      lookup?.['Node Type'] !== 'Index Scan' ||
      !planNodeUsesIndex(lookup, index) ||
      typeof condition !== 'string' ||
      !condition.startsWith(`((${keys[0]} = ANY ((InitPlan 1).col1)) AND (${keys[0]} < `) ||
      /\bOR\b/u.test(condition)
    )
      throw new Error(`${name} must delete only the limited page through ${index}`)
    return assertCutoffPage(name, [limit, page], [page], index, keys, 'exclusive')
  }
  const [root, lock] = nodes
  const [scan] = reads
  const locked = cutoffPage === 'locked'
  const condition = scan?.['Index Cond']
  // Normalize the timestamp and UUID literals in custom plans and binds in generic plans.
  const normalized =
    typeof condition === 'string'
      ? condition.replace(/'[^']*'::(?:timestamp with time zone|uuid)|\$\d+/gu, '?')
      : ''
  const window = cutoffPage === 'window' || cutoffPage === 'forward'
  const strict = locked || window || cutoffPage === 'exclusive'
  const cutoff = `(${keys[0]} ${strict ? '<' : '<='} ?)`
  const tuple = `ROW(${keys.join(', ')})`
  const bounds = [cutoff]
  if (window) bounds.push(`(${tuple} <= ROW(?, ?))`)
  if (cutoffPage === 'continuation' || cutoffPage === 'forward')
    bounds.push(`(${tuple} > ROW(?, ?))`)
  const expected = bounds.length === 1 ? cutoff : `(${bounds.join(' AND ')})`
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
