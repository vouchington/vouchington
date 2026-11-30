import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import type { ModuleTimingsReport } from '../../test-helpers/vitest-module-timings-reporter.mts'
import type { ShardTimings } from '../shard-timings.mts'

/**
 * One timings file from every shard's module timings report, keyed by repo-relative test file path.
 * A file's seconds are its whole cost in the worker: environment and harness setup, importing the
 * module and its setup files, and every test and hook (see VitestModuleTimingsReporter).
 */
export function mergeReports(
  reports: readonly ModuleTimingsReport[],
  root: string,
  generatedAt: Date,
): ShardTimings {
  const merged = new Map<string, number>()
  for (const report of reports) {
    for (const { moduleId, milliseconds } of report.modules) {
      const path = relative(root, moduleId)
      merged.set(path, (merged.get(path) ?? 0) + Math.max(0, milliseconds) / 1000)
    }
  }
  const seconds = Object.fromEntries(
    [...merged]
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([path, value]) => [path, Math.round(value * 1000) / 1000]),
  )
  return { generatedAt: generatedAt.toISOString(), seconds }
}

if (import.meta.main) {
  const [command, output, reportDirectory, expectedReports] = process.argv.slice(2)
  const validExpectedReports = /^[1-9]\d*$/.test(expectedReports ?? '')
  if (command !== 'merge' || !output || !reportDirectory || !validExpectedReports) {
    throw new Error('usage: timings.mts merge <output.json> <report-directory> <expected-count>')
  }
  const reports = globSync('**/*.json', { cwd: reportDirectory }).map(
    (path): ModuleTimingsReport =>
      JSON.parse(readFileSync(join(reportDirectory, path), 'utf8')) as ModuleTimingsReport,
  )
  // A listing that lags the uploads would record a partial suite as the whole one.
  if (reports.length !== Number(expectedReports)) {
    throw new Error(`expected ${expectedReports} module timings reports, found ${reports.length}`)
  }
  const timings = mergeReports(reports, process.cwd(), new Date())
  writeFileSync(output, `${JSON.stringify(timings, null, 2)}\n`)
  console.log(`merged ${reports.length} reports into ${Object.keys(timings.seconds).length} files`)
}
