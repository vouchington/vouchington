import { join } from 'node:path'
import { analyzePairedResults } from './analyze-command.mts'
import { EXPLAIN_SHARDS, readSelectedExplainShards } from './explain-shards.mts'
import { loadLatestPairedResults } from './paired-results.mts'
import { reportPlanAdvisory } from './plan-advisory.mts'
import {
  assertNoStaleSampleBaseline,
  assertSampleContributors,
} from './statistics-sample-baseline.mts'

if (import.meta.main) {
  const { filePath, capture } = await loadLatestPairedResults(join(import.meta.dirname, 'output'))
  const {
    passes: [results, repeatedResults],
    completed_scenario_ids: completedScenarioIds,
  } = capture
  const selected = readSelectedExplainShards()
  const fullRun = selected.length === EXPLAIN_SHARDS.length
  if (fullRun) reportPlanAdvisory(() => assertSampleContributors(results, repeatedResults))
  reportPlanAdvisory(() =>
    assertNoStaleSampleBaseline(results, repeatedResults, fullRun ? undefined : selected),
  )
  analyzePairedResults(
    filePath,
    results,
    repeatedResults,
    undefined,
    fullRun ? undefined : completedScenarioIds,
  )
  process.exit(0)
}
