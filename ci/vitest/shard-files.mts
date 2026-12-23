import { appendFileSync, existsSync, readFileSync } from 'node:fs'

import { assignShards, type FileSeconds } from '../assign-shards.mts'
import { parseFreshTimings } from '../shard-timings.mts'
import { BUDGET_SHARD, splitBudgetFiles } from './budget-shard.mts'
import { shardedJobPolicies } from './project-ownership-registry.mts'
import { decodeSelection } from '../test-plan/selection.mts'

// Timings that cover fewer of the current files than this are too thin to balance by.
export const VITEST_MIN_TIMED_FILE_FRACTION = 0.5

// Each list travels in one environment variable, which Linux caps at 128 KiB per string.
export const VITEST_MAX_SHARD_LIST_CHARS = 100_000

export type VitestShardFilesPlan = {
  /** Test files per one-based shard, as a space-joined list; empty means use `--shard`. */
  shardFiles: Record<string, string>
  /** Why the plan is empty, for the log. */
  fallbackReason?: string
}

/**
 * Vitest takes file arguments as path substrings, so a file whose path contains another file's
 * path would also run in that file's shard.
 */
export function findContainedPath(files: readonly string[]): [string, string] | undefined {
  for (const file of files) {
    const container = files.find(other => other !== file && other.includes(file))
    if (container !== undefined) return [file, container]
  }
  return undefined
}

/**
 * Time-balanced file lists for a fixed shard count, or an empty plan (the caller then splits with
 * `--shard`, leaving out a reserved budget shard) when the timings are missing, stale, or cover too
 * few of the current files, or when a file argument could match another file.
 */
export function planVitestShardFiles(
  files: readonly string[],
  timings: FileSeconds | undefined,
  shardTotal: number,
): VitestShardFilesPlan {
  if (timings === undefined) return { shardFiles: {}, fallbackReason: 'no fresh timings' }
  if (shardTotal > files.length) {
    return { shardFiles: {}, fallbackReason: `shard total ${shardTotal} exceeds file count` }
  }
  const timed = files.filter(file => Object.hasOwn(timings, file)).length
  if (timed < files.length * VITEST_MIN_TIMED_FILE_FRACTION) {
    return { shardFiles: {}, fallbackReason: `timings cover ${timed} of ${files.length} files` }
  }
  const ambiguous = findContainedPath(files)
  if (ambiguous !== undefined) {
    return {
      shardFiles: {},
      fallbackReason: `${ambiguous[0]} is a substring of ${ambiguous[1]}`,
    }
  }
  const shardFiles = Object.fromEntries(
    assignShards(files, timings, shardTotal).map((list, index) => [
      String(index + 1),
      list.join(' '),
    ]),
  )
  // An empty list would run that shard with `--shard` next to explicit lists, duplicating files.
  if (Object.values(shardFiles).some(list => list === '')) {
    return { shardFiles: {}, fallbackReason: 'a timing-balanced shard would be empty' }
  }
  const longest = Math.max(...Object.values(shardFiles).map(list => list.length))
  if (longest > VITEST_MAX_SHARD_LIST_CHARS) {
    return { shardFiles: {}, fallbackReason: `a shard file list is ${longest} characters long` }
  }
  return { shardFiles }
}

/**
 * `planVitestShardFiles` with the budget shard set aside. The budget shard runs its whole project,
 * whichever of its files were selected, so it gets no list; the other files share the other shards.
 */
export function planJobShardFiles(
  job: string,
  files: readonly string[],
  timings: FileSeconds | undefined,
  shardTotal: number,
): VitestShardFilesPlan & { budgetShard: number } {
  const { budget, ordinary } = splitBudgetFiles(job, files)
  if (budget.length === 0) {
    return { ...planVitestShardFiles(files, timings, shardTotal), budgetShard: 0 }
  }
  const ordinaryShards = shardTotal - 1
  if (ordinary.length === 0 ? ordinaryShards !== 0 : ordinaryShards === 0) {
    throw new Error(
      `${shardTotal} shards cannot hold the budget shard and ${ordinary.length} other files`,
    )
  }
  if (ordinary.length === 0) return { shardFiles: {}, budgetShard: BUDGET_SHARD }
  const plan = planVitestShardFiles(ordinary, timings, ordinaryShards)
  const shardFiles = Object.fromEntries(
    Object.entries(plan.shardFiles).map(([shard, list]) => [String(Number(shard) + 1), list]),
  )
  return { ...plan, shardFiles, budgetShard: BUDGET_SHARD }
}

function readTimings(path: string | undefined): FileSeconds | undefined {
  if (!path || !existsSync(path)) return undefined
  return parseFreshTimings(readFileSync(path, 'utf8'), new Date())
}

export async function resolveShardFiles(
  job: string,
  selected: string[] | undefined,
  shards: number,
  event: string | undefined,
  loadSuite: () => Promise<string[] | undefined>,
) {
  // Other selected jobs can assign files before installing workspace dependencies.
  if (selected !== undefined && (job !== 'test-backend-unit' || event !== 'merge_group')) {
    return { files: selected, fullSuite: false }
  }
  const suite = await loadSuite()
  if (suite === undefined) throw new Error(`No Vitest files are registered for ${job}`)
  if (selected === undefined) return { files: suite, fullSuite: true }

  // #8921 and #9273 both selected over 97%. Complete these runs only if the
  // existing matrix has room. Only the live suite can establish freshness.
  // A completed run is then laid out like a full suite, and the budget shard it
  // may add to the run needs a matrix entry besides the one for the other files.
  const policy = shardedJobPolicies()[job]
  const reserved = splitBudgetFiles(job, suite).budget.length > 0 ? 1 : 0
  if (
    policy?.mode === 'file-count' &&
    shards > reserved &&
    suite.length <= shards * policy.filesPerShard &&
    selected.length >= suite.length * 0.97
  ) {
    return { files: suite, fullSuite: true }
  }
  return { files: selected, fullSuite: false }
}

if (import.meta.main) {
  const [job, shardTotal] = process.argv.slice(2)
  if (job === undefined || !/^[1-9]\d*$/.test(shardTotal ?? '')) {
    throw new Error('usage: node ci/vitest/shard-files.mts <job> <shard-total>')
  }
  const selected = decodeSelection(process.env['CI_TEST_SELECTION'])
  const { files, fullSuite } = await resolveShardFiles(
    job,
    selected,
    Number(shardTotal),
    process.env['GITHUB_EVENT_NAME'],
    async () => (await import('./job-suite-count.mts')).jobSuiteFiles(process.cwd()).get(job),
  )
  let plan = planJobShardFiles(
    job,
    files,
    readTimings(process.env['VITEST_TIMINGS_FILE']),
    Number(shardTotal),
  )
  if (!fullSuite && plan.fallbackReason !== undefined) {
    const uniform = Object.fromEntries(files.map(file => [file, 1]))
    plan = planJobShardFiles(job, files, uniform, Number(shardTotal))
  }
  const output = process.env['GITHUB_OUTPUT']
  if (output && job === 'test-backend-unit') {
    appendFileSync(output, `full-suite=${fullSuite}\nbudget-shard=${plan.budgetShard}\n`)
  }
  if (output) appendFileSync(output, `shard-files=${JSON.stringify(plan.shardFiles)}\n`)
  console.log(
    plan.fallbackReason === undefined
      ? `[shard-files] ${files.length} files in ${shardTotal} shards`
      : `[shard-files] falling back to --shard=i/n: ${plan.fallbackReason}`,
  )
}
