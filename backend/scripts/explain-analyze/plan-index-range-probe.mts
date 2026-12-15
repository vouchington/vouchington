import { planNodeUsesIndex, type PlanNode } from '@vouchington/explain-plan'
import { constrainsBound, constrainsKeys } from './plan-index-condition.mts'
import type { BoundedIndexRead } from './plan-index-reads.mts'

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
