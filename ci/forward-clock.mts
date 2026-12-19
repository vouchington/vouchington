import { appendFileSync } from 'node:fs'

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

/** One matrix entry per suite, offset and backend-unit shard. Unsharded suites run as `1/1`. */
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
    }
  }
  return { include }
}

/** Share the shifted database and emulators by sharding web API and backend unit in one Vitest run. */
export function projectArgsForJob(job: string): string[] {
  const projects: string[] = []
  for (const [project, owner] of Object.entries(projectToJob())) {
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

function writeOutput(key: string, value: string): void {
  const output = process.env['GITHUB_OUTPUT']
  if (output) appendFileSync(output, `${key}=${value}\n`)
  console.log(`[forward-clock] ${key}=${value}`)
}

if (import.meta.main) {
  const [command, argument] = process.argv.slice(2)
  if (command === 'matrix' && argument !== undefined) {
    writeOutput('matrix', JSON.stringify(forwardClockMatrix(Number(argument))))
  } else if (command === 'project-args' && argument !== undefined) {
    console.log(projectArgsForJob(argument).join(' '))
  } else {
    throw new Error(
      'usage: node ci/forward-clock.mts matrix <backend-unit-shards> | project-args <job>',
    )
  }
}
