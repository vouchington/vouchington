import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { FileSeconds } from '../assign-shards.mts'
import { parseFreshTimings, type ShardTimings } from '../shard-timings.mts'
import { isRunnablePlaywrightSpec, runnablePlaywrightSpecs } from './shard-total.mts'

type JsonReport = {
  suites?: JsonReport[]
  specs?: { file: string; tests: { results: { duration: number }[] }[] }[]
}

/** Summed test seconds per spec file (relative to the test directory) in one Playwright JSON report. */
export function fileSecondsFromReport(report: JsonReport): Map<string, number> {
  const seconds = new Map<string, number>()
  const visit = (suite: JsonReport): void => {
    for (const spec of suite.specs ?? []) {
      const milliseconds = spec.tests.reduce(
        (sum, test) => sum + test.results.reduce((inner, result) => inner + result.duration, 0),
        0,
      )
      seconds.set(spec.file, (seconds.get(spec.file) ?? 0) + milliseconds / 1000)
    }
    suite.suites?.forEach(visit)
  }
  visit(report)
  return seconds
}

/**
 * One timings file from the reports of the shards that passed, keyed by repo-relative spec path.
 * A spec with no fresh timing (its shard failed or uploaded nothing) keeps its `previous` timing;
 * a spec with neither stays unrecorded, and the shard planner gives it the median of the rest.
 */
export function mergeReports(
  reports: readonly JsonReport[],
  testDirectory: string,
  generatedAt: Date,
  previous: FileSeconds = {},
): ShardTimings {
  const merged = new Map<string, number>(Object.entries(previous))
  const fresh = new Set<string>()
  for (const report of reports) {
    for (const [file, seconds] of fileSecondsFromReport(report)) {
      // The reporter paths are relative to the root directory, which is the test directory here.
      const path = file.startsWith(`${testDirectory}/`) ? file : `${testDirectory}/${file}`
      // The first fresh value replaces the carried-over one; a split spec sums across reports.
      merged.set(path, (fresh.has(path) ? (merged.get(path) ?? 0) : 0) + seconds)
      fresh.add(path)
    }
  }
  const seconds = Object.fromEntries(
    [...merged]
      .filter(([path]) => path.endsWith('.spec.mts'))
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([path, value]) => [path, Math.round(value * 1000) / 1000]),
  )
  return { generatedAt: generatedAt.toISOString(), seconds }
}

if (import.meta.main) {
  const [command, output, reportDirectory, shardTotal, previousFile] = process.argv.slice(2)
  if (command !== 'merge' || !output || !reportDirectory || !/^[1-9]\d*$/.test(shardTotal ?? '')) {
    throw new Error(
      'usage: timings.mts merge <output.json> <report-directory> <shard-total> [previous.json]',
    )
  }
  const reports = globSync('**/*.json', { cwd: reportDirectory }).map(
    (path): JsonReport =>
      JSON.parse(readFileSync(join(reportDirectory, path), 'utf8')) as JsonReport,
  )
  if (reports.length > Number(shardTotal)) {
    throw new Error(
      `expected at most ${shardTotal} Playwright JSON reports, found ${reports.length}`,
    )
  }
  if (reports.length === 0) {
    console.log('::warning::No shard passed, so no Playwright timings were saved')
  } else {
    const previousText =
      previousFile && existsSync(previousFile) ? readFileSync(previousFile, 'utf8') : undefined
    const previous = parseFreshTimings(previousText, new Date()) ?? {}
    // A deleted or renamed spec must not stay in the file forever.
    const current = new Set(runnablePlaywrightSpecs(process.cwd()))
    const kept = Object.fromEntries(
      Object.entries(previous).filter(
        ([path]) => isRunnablePlaywrightSpec(path) && current.has(path),
      ),
    )
    const timings = mergeReports(reports, 'playwright/tests', new Date(), kept)
    writeFileSync(output, `${JSON.stringify(timings, null, 2)}\n`)
    console.log(
      `merged ${reports.length} of ${shardTotal} shard reports into ${Object.keys(timings.seconds).length} files`,
    )
  }
}
