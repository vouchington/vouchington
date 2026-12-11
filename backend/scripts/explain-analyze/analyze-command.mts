import {
  assertNoPressureRegressions,
  type ExplainResult,
  formatMarkdownReport,
  getExplainResultIdentity,
  type PressureBaseline,
} from '@vouchington/explain-plan'
import { assertBufferBudget } from './buffer-gate.mts'
import { assertNoExcessivePlanWork } from './excessive-plan-work.mts'
import { assertNoGenericPlanRegressions } from './generic-plan-regressions.mts'
import { PLAN_ANALYSIS_OPTIONS } from './plan-analysis-options.mts'
import { reportPlanAdvisory } from './plan-advisory.mts'
import { RESOURCE_PRESSURE_BASELINE } from './resource-pressure-baseline.mts'
import { SEQ_SCAN_BASELINE, assertNoNewSeqScans, getSeqScanNearTies } from './seq-scan-baseline.mts'

function getUserLabel(name: string): 'baseline' | 'heavy' {
  return name.split(':').some(segment => segment === 'heavy' || segment.startsWith('heavy-'))
    ? 'heavy'
    : 'baseline'
}

function getDisplayName(name: string): string {
  return name.replace(/:heavy(?=:|$)/, '')
}

export function analyzePairedResults(
  filePath: string,
  results: readonly ExplainResult[],
  repeatedResults: readonly ExplainResult[],
  baseline: PressureBaseline = RESOURCE_PRESSURE_BASELINE,
  completedScenarioIds?: readonly string[],
): void {
  console.error(`Reading: ${filePath}`)
  if (results.length === 0 || repeatedResults.length === 0)
    throw new Error('Latest EXPLAIN output contains no query results')
  const identity = (result: ExplainResult) =>
    JSON.stringify([getExplainResultIdentity(result), result.query_text])
  const first = results.map(identity).toSorted()
  const repeated = repeatedResults.map(identity).toSorted()
  if (new Set(first).size !== first.length || JSON.stringify(first) !== JSON.stringify(repeated))
    throw new Error('Repeated EXPLAIN capture changed its query identities')

  reportPlanAdvisory(() => {
    const unstable = assertNoNewSeqScans(
      results,
      repeatedResults,
      SEQ_SCAN_BASELINE,
      completedScenarioIds,
    )
    if (unstable.onlyFirst.length > 0 || unstable.onlyRepeated.length > 0)
      console.error(`Unstable sequential scans (advisory): ${JSON.stringify(unstable)}`)
  })
  const nearTies = getSeqScanNearTies(results, repeatedResults)
  if (nearTies.length > 0)
    console.error(
      `Sequential scans within a near-tie of an index plan (advisory): ${nearTies.join(',')}`,
    )
  reportPlanAdvisory(() => assertNoPressureRegressions(results, repeatedResults, baseline))
  reportPlanAdvisory(() => assertNoGenericPlanRegressions(results, repeatedResults))
  assertNoExcessivePlanWork(results, repeatedResults)
  const staleBufferEntries = assertBufferBudget(results, repeatedResults)
  if (staleBufferEntries.length > 0)
    console.error(`Stale buffer baseline entries (advisory): ${staleBufferEntries.join(', ')}`)
  console.error(`Loaded ${results.length} query results`)

  console.log(
    formatMarkdownReport(results, {
      ...PLAN_ANALYSIS_OPTIONS,
      source: filePath,
      displayName: getDisplayName,
      columns: [{ header: 'User', value: result => getUserLabel(result.name) }],
    }),
  )
}
