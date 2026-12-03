import { join } from 'node:path'
import { analyzePairedResults } from './analyze-command.mts'
import { loadLatestPairedResults } from './paired-results.mts'
import { assertNoStaleSampleBaseline } from './statistics-sample-baseline.mts'

if (import.meta.main) {
  const { filePath, results, repeatedResults } = loadLatestPairedResults(
    join(import.meta.dirname, 'output'),
  )
  assertNoStaleSampleBaseline([...results, ...repeatedResults])
  analyzePairedResults(filePath, results, repeatedResults)
  process.exit(0)
}
