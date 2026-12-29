import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { projectToJob } from './vitest/project-ownership-registry.mts'

/** How far past the real clock each scheduled run shifts both the test process and Postgres. */
export const FORWARD_CLOCK_OFFSET_DAYS = [60, 90] as const

export type ForwardClockEntry = {
  /** Artifact-safe name: suite, offset and shard, for example `backend-unit-60d-shard-2-of-3`. */
  name: string
  suite: string
  job: string
  offset_days: number
  shard: string
}

/** Matrix jobs for forward-clock (see `ci/vitest/project-ownership.mts`). */
const SUITE_JOBS = ['test-backend-modules', 'test-backend-unit'] as const

const BUDGET_PROJECT = 'backend-platform-stats-cache'

/** The `shard` of the backend-unit entry that runs only the statement budget project. */
const BUDGET_ENTRY_SHARD = 'budget'

/**
 * One matrix entry per suite, offset and backend-unit shard, plus one per offset for the statement
 * budget project, which needs its own database. Unsharded suites run as `1/1`.
 */
export function forwardClockMatrix(
  backendUnitShardTotal: number,
  offsets: readonly number[] = FORWARD_CLOCK_OFFSET_DAYS,
): { include: ForwardClockEntry[] } {
  if (!Number.isInteger(backendUnitShardTotal) || backendUnitShardTotal < 1) {
    throw new Error(
      `backend-unit shard total must be a positive integer, got ${backendUnitShardTotal}`,
    )
  }
  const include: ForwardClockEntry[] = []
  for (const offset of offsets) {
    for (const job of SUITE_JOBS) {
      const total = job === 'test-backend-unit' ? backendUnitShardTotal : 1
      for (let index = 1; index <= total; index += 1) {
        const suite = job.replace(/^test-/u, '')
        include.push({
          name: `${suite}-${offset}d-shard-${index}-of-${total}`,
          suite,
          job,
          offset_days: offset,
          shard: `${index}/${total}`,
        })
      }
      if (job === 'test-backend-unit') {
        include.push({
          name: `backend-unit-${offset}d-budget`,
          suite: 'backend-unit',
          job,
          offset_days: offset,
          shard: BUDGET_ENTRY_SHARD,
        })
      }
    }
  }
  return { include }
}

/** Share the shifted database and emulators by sharding web API and backend unit in one Vitest run. */
export function projectArgsForJob(job: string, shard?: string): string[] {
  if (shard === BUDGET_ENTRY_SHARD) return ['--project', BUDGET_PROJECT]
  const projects: string[] = []
  for (const [project, owner] of Object.entries(projectToJob())) {
    if (project === BUDGET_PROJECT) continue
    if (owner === job || (job === 'test-backend-unit' && owner === 'test-web-api')) {
      projects.push(project)
    }
  }
  if (projects.length === 0) throw new Error(`no Vitest projects are owned by ${job}`)
  return projects.toSorted().flatMap(project => ['--project', project])
}

// The RSS fetch test calls the real example.com. Checking its TLS certificate against
// the shifted clock can fail even when the certificate is valid today.
export const CLOCK_INCOMPATIBLE_TEST_GLOBS = [
  '**/backend/services/rss-feeds/__tests__/fetch.generated.test.mts',
] as const

// Each matrix artifact is flat, including projects whose names contain slashes.
export function moduleReports() {
  const reports = new Map<string, string>()
  for (const project of projectArgsForJob('test-backend-modules')) {
    if (project === '--project') continue
    const name = `${project.replaceAll('/', '-')}.junit.xml`
    if (reports.has(name)) throw new Error(`Duplicate forward-clock report: ${name}`)
    reports.set(name, project)
  }
  return reports
}

// A failed project should leave its report and never prevent the next project from running.
export function runForwardClockModules(
  directory: string,
  run = (args: string[]) => spawnSync('bun', args, { stdio: 'inherit' }).status,
): void {
  mkdirSync(directory)
  const failed: string[] = []
  for (const [name, project] of moduleReports()) {
    const report = join(directory, name)
    const status = run([
      '--no-env-file',
      'test-helpers/bun-test/run.mts',
      project,
      '--forward-clock',
      '--junit',
      report,
    ])
    const artifact = statSync(report, { throwIfNoEntry: false })
    if (!artifact?.isFile() || !artifact.size) {
      failed.push(project)
    } else if (status !== 0) {
      // A launcher guard can fail even when every reported test passed.
      writeFileSync(`${report}.failed`, `${project}\n`)
      failed.push(project)
    }
  }
  if (failed.length) throw new Error(`Forward-clock failures: ${failed.join(', ')}`)
}

function writeOutput(key: string, value: string): void {
  const output = process.env['GITHUB_OUTPUT']
  if (output) appendFileSync(output, `${key}=${value}\n`)
  console.log(`[forward-clock] ${key}=${value}`)
}

if (import.meta.main) {
  const [command, argument, shard] = process.argv.slice(2)
  if (command === 'matrix' && argument !== undefined) {
    writeOutput('matrix', JSON.stringify(forwardClockMatrix(Number(argument))))
  } else if (command === 'modules' && argument !== undefined) {
    runForwardClockModules(argument)
  } else if (command === 'project-args' && argument !== undefined) {
    console.log(projectArgsForJob(argument, shard).join(' '))
  } else {
    throw new Error(
      'usage: node ci/forward-clock.mts matrix <backend-unit-shards> | modules <directory> | project-args <job> [shard]',
    )
  }
}
