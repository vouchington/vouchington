import { appendFileSync } from 'node:fs'

import { decodeSelection } from '../test-plan/selection.mts'
import { GITHUB_MATRIX_MAX_JOBS } from '../shard-limits.mts'
import { shardedJobPolicies } from './project-ownership-registry.mts'
import { splitBudgetFiles } from './budget-shard.mts'
import { findContainedPath } from './shard-files.mts'

const SHARDED_JOB_POLICIES = shardedJobPolicies()

function shardTotalFor(fileCount: number, filesPerShard: number): number {
  return Math.min(GITHUB_MATRIX_MAX_JOBS, Math.max(1, Math.ceil(fileCount / filesPerShard)))
}

export function parseFilesPerShardOverride(override: string | undefined): number | undefined {
  if (override === undefined || override === '') return undefined
  if (!/^[1-9][0-9]*$/.test(override)) {
    throw new Error(
      `files-per-shard override must be a positive integer, got: ${JSON.stringify(override)}`,
    )
  }
  return Number(override)
}

export function resolveShardTotalFromSuiteCount(
  job: string,
  suiteFileCount?: number,
  filesPerShardOverride?: string,
): number {
  const policy = SHARDED_JOB_POLICIES[job]
  if (policy === undefined) throw new Error(`No sharding policy is registered for ${job}`)
  if (policy.mode === 'fixed') return policy.shards

  if (suiteFileCount === undefined || suiteFileCount <= 0) {
    throw new Error(`live suite file count for ${job} must be a positive integer`)
  }
  const filesPerShard = parseFilesPerShardOverride(filesPerShardOverride) ?? policy.filesPerShard
  return shardTotalFor(suiteFileCount, filesPerShard)
}

/** The full backend-unit suite has budget and other files, so it needs a shard for each. */
export function withBudgetShard(job: string, total: number): number {
  return job === 'test-backend-unit' ? Math.max(total, 2) : total
}

/**
 * The reserved budget shard takes no other files, so a selection with both kinds is sized from its
 * other files and the reserved shard is added.
 */
function resolveSelectedShardTotal(
  job: string,
  selected: readonly string[],
  filesPerShardOverride?: string,
): number {
  const { budget, ordinary } = splitBudgetFiles(job, selected)
  const reserved = budget.length > 0 && ordinary.length > 0 ? 1 : 0
  const sized = reserved === 1 ? ordinary : selected
  let total = resolveShardTotalFromSuiteCount(job, sized.length, filesPerShardOverride)
  // A launcher change selects both isolated suites together. Their separate runtimes
  // run sequentially and cannot share the data-store project's warm module graph.
  if (job === 'test-backend-unit' && !filesPerShardOverride) {
    const isolated = ordinary.filter(
      file => file.endsWith('.mock.test.mts') || file.endsWith('.real-glide.test.mts'),
    )
    total = Math.max(total, shardTotalFor(isolated.length, 180))
  }
  return Math.min(GITHUB_MATRIX_MAX_JOBS, Math.min(sized.length, total) + reserved)
}

export async function resolveShardTotal(
  job: string,
  worktreeRoot = process.cwd(),
  filesPerShardOverride?: string,
): Promise<number> {
  const policy = SHARDED_JOB_POLICIES[job]
  if (policy === undefined) throw new Error(`No sharding policy is registered for ${job}`)
  if (policy.mode === 'fixed') return policy.shards
  const { countJobSuiteFiles } = await import('./job-suite-count.mts')
  return resolveShardTotalFromSuiteCount(
    job,
    countJobSuiteFiles(worktreeRoot).get(job),
    filesPerShardOverride,
  )
}

function writeOutput(key: string, value: string): void {
  const output = process.env['GITHUB_OUTPUT']
  if (output) appendFileSync(output, `${key}=${value}\n`)
  console.log(`[shard-total] ${key}=${value}`)
}

if (import.meta.main) {
  const [job] = process.argv.slice(2)
  if (job === undefined) throw new Error('usage: node ci/vitest/shard-total.mts <job>')
  const selected = decodeSelection(process.env['CI_TEST_SELECTION'])
  const override = process.env['FILES_PER_SHARD_OVERRIDE']
  const total =
    selected === undefined || findContainedPath(selected) !== undefined
      ? withBudgetShard(job, await resolveShardTotal(job, undefined, override))
      : resolveSelectedShardTotal(job, selected, override)
  writeOutput('shard-total', String(total))
}
