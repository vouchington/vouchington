import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { ShardTimings } from '../shard-timings.mts'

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

/** One timings file from every shard's report, keyed by repo-relative spec path. */
export function mergeReports(
  reports: readonly JsonReport[],
  testDirectory: string,
  generatedAt: Date,
): ShardTimings {
  const merged = new Map<string, number>()
  for (const report of reports) {
    for (const [file, seconds] of fileSecondsFromReport(report)) {
      // The reporter paths are relative to the root directory, which is the test directory here.
      const path = file.startsWith(`${testDirectory}/`) ? file : `${testDirectory}/${file}`
      merged.set(path, (merged.get(path) ?? 0) + seconds)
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
  const [command, output, reportDirectory, expectedReports] = process.argv.slice(2)
  const validExpectedReports = /^[1-9]\d*$/.test(expectedReports ?? '')
  if (command !== 'merge' || !output || !reportDirectory || !validExpectedReports) {
    throw new Error(
      'usage: timings.mts merge <output.json> <report-directory> <expected-report-count>',
    )
  }
  const reports = globSync('**/*.json', { cwd: reportDirectory }).map(
    (path): JsonReport =>
      JSON.parse(readFileSync(join(reportDirectory, path), 'utf8')) as JsonReport,
  )
  // A listing that lags the uploads would record a partial suite as the whole one.
  if (reports.length !== Number(expectedReports)) {
    throw new Error(`expected ${expectedReports} Playwright JSON reports, found ${reports.length}`)
  }
  const timings = mergeReports(reports, 'playwright/tests', new Date())
  writeFileSync(output, `${JSON.stringify(timings, null, 2)}\n`)
  console.log(`merged ${reports.length} reports into ${Object.keys(timings.seconds).length} files`)
}
