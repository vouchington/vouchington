import { type PlanNode, planNodeUsesIndex } from '@vouchington/explain-plan'

/**
 * An unfiltered read bounded by `condition` on `index`: an index scan, or a bitmap heap scan fed
 * by one bitmap index scan. Which one costs less depends on the fixture's physical row order.
 */
export function seeksOnly(scan: PlanNode | undefined, index: string, condition: string): boolean {
  if (!scan || scan.Filter !== undefined) return false
  let probe: PlanNode | undefined = scan
  if (scan['Node Type'] === 'Bitmap Heap Scan') {
    const plans = scan.Plans
    if (scan['Recheck Cond'] !== condition || !Array.isArray(plans) || plans.length !== 1)
      return false
    probe = plans[0] as PlanNode
    if (probe['Node Type'] !== 'Bitmap Index Scan') return false
  } else if (scan['Node Type'] !== 'Index Scan') return false
  return planNodeUsesIndex(probe, index) && probe['Index Cond'] === condition
}
