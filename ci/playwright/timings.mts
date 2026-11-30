import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { FileSeconds } from '../assign-shards.mts'

// Timings older than this no longer describe the suite closely enough to balance by.
export const PLAYWRIGHT_TIMINGS_MAX_AGE_DAYS = 14

export type PlaywrightTimings = { generatedAt: string; seconds: FileSeconds }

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
): PlaywrightTimings {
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

/**
 * The recorded timings, or undefined when the text is absent, unparseable, of the wrong shape, or
 * older than the maximum age. Callers fall back to count-based sharding on undefined.
 */
export function parseFreshTimings(text: string | undefined, now: Date): FileSeconds | undefined {
  if (text === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const { generatedAt, seconds } = parsed as Partial<PlaywrightTimings>
  if (typeof generatedAt !== 'string' || typeof seconds !== 'object' || seconds === null) {
    return undefined
  }
  const ageMilliseconds = now.getTime() - Date.parse(generatedAt)
  if (!(ageMilliseconds <= PLAYWRIGHT_TIMINGS_MAX_AGE_DAYS * 86_400_000)) return undefined
  const entries = Object.entries(seconds)
  const valid = entries.every(
    ([, value]) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
  )
  return valid && entries.length > 0 ? seconds : undefined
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
