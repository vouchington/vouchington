import { join } from 'node:path'
import { analyzePairedResults } from './analyze-command.mts'
import { EXPLAIN_SHARDS, readSelectedExplainShards } from './explain-shards.mts'
import { loadLatestPairedResults } from './paired-results.mts'
import { reportPlanAdvisory } from './plan-advisory.mts'
import { assertNoStaleSampleBaseline } from './statistics-sample-baseline.mts'

if (import.meta.main) {
  const { filePath, results, repeatedResults, completedScenarioIds } = loadLatestPairedResults(
    join(import.meta.dirname, 'output'),
  )
  const fullRun = readSelectedExplainShards().length === EXPLAIN_SHARDS.length
  if (fullRun)
    reportPlanAdvisory(() => assertNoStaleSampleBaseline([...results, ...repeatedResults]))
  analyzePairedResults(
    filePath,
    results,
    repeatedResults,
    undefined,
    fullRun ? undefined : completedScenarioIds,
  )
  process.exit(0)
}
