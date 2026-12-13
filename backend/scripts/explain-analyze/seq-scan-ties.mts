import {
  collectNodes,
  planTotalCost,
  type ExplainProbe,
  type ExplainResult,
  isLargeTable,
} from '@vouchington/explain-plan'
import { PLAN_ANALYSIS_OPTIONS, parentRelationName } from './plan-analysis-options.mts'

/**
 * A sequential scan is a near-tie when avoiding every sequential scan raises the statement's
 * planned cost by at most this fraction of the scans' own cost. The planner then has an index
 * alternative it prices almost the same, so the choice can flip between databases. Merge-group
 * run 38992808434 priced the same `posts` sequential scan at 10676 in one CI database and 12208 in
 * another, a 14% drift; locally the bitmap alternative priced 11262 against a 11304 sequential scan.
 * 25% covers that drift. A clearly better index costs far more than a quarter of the scan.
 */
const SEQ_SCAN_TIE_RATIO = 0.25

type AlternativeProbe = ExplainProbe & { avoids_target_scans: boolean }
type ForcedProbe = ExplainProbe & { scan_costs: Record<string, number> }

export function alternativeCost(result: ExplainResult): number | undefined {
  const probe = result.probes?.no_seq_scan as AlternativeProbe | undefined
  return probe?.avoids_target_scans ? probe.total_cost : undefined
}

export function forcedScanCosts(result: ExplainResult) {
  const probe = result.probes?.force_seq_scan as ForcedProbe | undefined
  return probe?.scan_costs ?? {}
}

export function alternativeProbe(probe: ExplainProbe, avoids: boolean): AlternativeProbe {
  return { ...probe, avoids_target_scans: avoids }
}

export function forcedProbe(probe: ExplainProbe, costs: Record<string, number>): ForcedProbe {
  return { ...probe, scan_costs: costs }
}

/** The forced plan's total cost and the cost of its sequential scan nodes on one relation. */
type ForcedSeqScan = { total_cost: number; scan_cost: number }

/**
 * The probe plan's total cost, only when it really avoids a sequential scan of every relation in
 * `scannedRelations`. With no usable index the probe keeps the (disabled) sequential scan at the
 * same cost, which would otherwise read as a tie and hide a missing index.
 */
export function costWithoutSeqScan(
  probePlan: unknown,
  scannedRelations: readonly string[],
): number | undefined {
  const stillScanned = new Set(
    collectNodes(probePlan).flatMap(node =>
      node.seqScan && node.relationName ? [parentRelationName(node.relationName)] : [],
    ),
  )
  if (scannedRelations.some(relation => stillScanned.has(relation))) return undefined
  return planTotalCost(probePlan)
}

function seqScanCost(plan: unknown): number {
  return collectNodes(plan).reduce(
    (sum, node) =>
      node.seqScan && node.relationName && isLargeTable(node.relationName, PLAN_ANALYSIS_OPTIONS)
        ? sum + node.cost
        : sum,
    0,
  )
}

/**
 * The forced plan's costs, only when it really sequentially scans `relation`. A forced plan that
 * keeps no scan of it (an index-only path the planner still found, or a rewritten statement)
 * proves nothing about the baselined scan.
 */
export function forcedSeqScan(probePlan: unknown, relation: string): ForcedSeqScan | undefined {
  const scans = collectNodes(probePlan).filter(
    node =>
      node.seqScan &&
      node.relationName &&
      isLargeTable(node.relationName, PLAN_ANALYSIS_OPTIONS) &&
      parentRelationName(node.relationName) === relation,
  )
  const totalCost = planTotalCost(probePlan)
  return scans.length > 0 && totalCost !== undefined
    ? { total_cost: totalCost, scan_cost: scans.reduce((sum, node) => sum + node.cost, 0) }
    : undefined
}

/**
 * Cost of the chosen plan's scans of `relation`. Postgres prices `Total Cost` for one loop,
 * so a nested-loop index probe is the per-loop cost times its executions.
 */
function chosenRelationCost(plan: unknown, relation: string): number | undefined {
  const scans = collectNodes(plan).filter(
    node => node.relationName && parentRelationName(node.relationName) === relation,
  )
  return scans.length > 0
    ? scans.reduce((sum, node) => sum + node.cost * node.actualLoops, 0)
    : undefined
}

/**
 * A baselined scan the planner no longer chose is a near-tie, not a fix, when forcing it back
 * costs at most SEQ_SCAN_TIE_RATIO of that scan more than the chosen plan. The forced plan
 * disables every index path, so its total also moves unrelated joins (CI run 40427732470: a
 * 4e12 total for a statement chosen at 6e7). The scan nodes' own costs are compared as well,
 * each chosen node times its loops. That keeps a 321 versus 318 `topics` choice a tie however
 * the rest of the statement replans, and a nested-loop index probe is not a fix merely because
 * one execution is cheap.
 */
export function isStaleSeqScanNearTie(result: ExplainResult, relation: string): boolean {
  const forced = result.probes?.force_seq_scan
  const scanCost = forcedScanCosts(result)[relation]
  const chosen = planTotalCost(result.plan)
  if (forced === undefined || scanCost === undefined || chosen === undefined) return false
  const limit = scanCost * SEQ_SCAN_TIE_RATIO
  if (forced.total_cost - chosen <= limit) return true
  const chosenScan = chosenRelationCost(result.plan, relation)
  return chosenScan !== undefined && scanCost - chosenScan <= limit
}

export function isSeqScanNearTie(result: ExplainResult): boolean {
  const withoutSeqScan = alternativeCost(result)
  const withSeqScan = planTotalCost(result.plan)
  const scanCost = seqScanCost(result.plan)
  if (withoutSeqScan === undefined || withSeqScan === undefined || scanCost === 0) return false
  return withoutSeqScan - withSeqScan <= scanCost * SEQ_SCAN_TIE_RATIO
}
