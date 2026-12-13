import {
  type ExplainResult,
  getExplainResultIdentity,
  getLargeTableSeqScanRelations,
} from '@vouchington/explain-plan'
import { explainProbe } from '@voucha/test-helpers/explain-analyze'
import type { Capture } from './capture-input.mts'
import { getSelectiveScanRelations } from './excessive-plan-work.mts'
import { PLAN_ANALYSIS_OPTIONS } from './plan-analysis-options.mts'
import type { SeqScanBaseline } from './seq-scan-baseline.mts'
import {
  costWithoutSeqScan,
  forcedSeqScan,
  alternativeProbe,
  forcedProbe,
} from './seq-scan-ties.mts'

// The paired captures share one database, so they cannot show that a sequential scan is a coin
// flip across databases. Price the same statement without sequential scans, plan only, so the
// gate can tell a near-tie from a missing index (see seq-scan-ties.mts).
export async function withScanProbes(
  input: Capture,
  result: ExplainResult,
  baseline: SeqScanBaseline,
) {
  const scannedRelations = getLargeTableSeqScanRelations(result, PLAN_ANALYSIS_OPTIONS)
  const forced = await probeBaselinedScans(input, result, scannedRelations, baseline)
  const probedRelations = [...new Set([...scannedRelations, ...getSelectiveScanRelations(result)])]
  const alternative = await probeWithoutSeqScan(input, probedRelations)
  if (!forced && !alternative) return result
  return {
    ...result,
    probes: {
      ...result.probes,
      ...(forced && { force_seq_scan: forced }),
      ...(alternative && { no_seq_scan: alternative }),
    },
  }
}

async function probeWithoutSeqScan(input: Capture, probedRelations: readonly string[]) {
  if (probedRelations.length === 0) return
  const { plan, ...probe } = await explainProbe({
    ...input,
    localSettings: { ...input.localSettings, enable_seqscan: 'off' },
  })
  return alternativeProbe(probe, costWithoutSeqScan(plan, probedRelations) !== undefined)
}

// The mirror image: a baselined scan the planner skipped this run may only have lost a coin flip.
// Plan the statement plan-only with every index path disabled; a forced scan priced within
// SEQ_SCAN_TIE_RATIO of the chosen plan keeps the stale entry advisory.
async function probeBaselinedScans(
  input: Capture,
  result: ExplainResult,
  scannedRelations: readonly string[],
  baseline: SeqScanBaseline,
) {
  const baselined = (baseline[getExplainResultIdentity(result)] ?? []).filter(
    relation => !scannedRelations.includes(relation),
  )
  if (baselined.length === 0) return
  const { plan, ...forced } = await explainProbe({
    ...input,
    localSettings: {
      ...input.localSettings,
      enable_indexscan: 'off',
      enable_bitmapscan: 'off',
      enable_indexonlyscan: 'off',
    },
  })
  const scans = Object.fromEntries(
    baselined.flatMap(relation => {
      const scan = forcedSeqScan(plan, relation)
      return scan ? [[relation, scan.scan_cost]] : []
    }),
  )
  return forcedProbe(forced, scans)
}
