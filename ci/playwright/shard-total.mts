import { appendFileSync, existsSync, globSync, readFileSync } from 'node:fs'

import { assignShards, secondsPerFile, type FileSeconds } from '../assign-shards.mts'
import { GITHUB_MATRIX_MAX_JOBS } from '../shard-limits.mts'
import { decodeSelection } from '../test-plan/selection.mts'
import { parseFreshTimings } from '../shard-timings.mts'

export { GITHUB_MATRIX_MAX_JOBS } from '../shard-limits.mts'

// Hosted-runner measurement: full-suite PR runs average about 6.1 seconds of test-step time per
// spec with three Playwright workers.
export const PLAYWRIGHT_ESTIMATED_SECONDS_PER_SPEC = 6.1
// Allocation heuristic, not a per-spec SLA: this is the average per-shard test-execution budget the
// shard-total formula below solves against. Playwright's --shard splits by test count, not time, and
// the alphabetically last shards hold the heaviest specs (topics/), so the slowest shard runs about
// 1.25x the average (merge-queue runs, 2026-11-23: 999 s of summed test time against a 803 s mean at
// eight shards). The "Run Playwright tests" step adds about 35 seconds of server startup and is
// killed at 480 seconds. A 200-second average puts the heaviest shard near 285 seconds, about 40%
// under that kill. The previous 300-second budget (eight shards) left the heaviest at a median of
// 364 seconds, 24% under it, so a runner that was 1.3x slower killed shards whose tests all passed.
// The current full suite resolves to eleven shards.
export const PLAYWRIGHT_EXECUTION_BUDGET_SECONDS = 200

// Matches PLAYWRIGHT_MAX_WORKERS in tests-playwright.yml. Recorded timings are summed test seconds
// across workers, so a shard's wall time is about its recorded seconds divided by this.
export const PLAYWRIGHT_WORKERS_PER_SHARD = 3
// Timings that cover fewer of the current specs than this are too thin to balance by.
export const PLAYWRIGHT_MIN_TIMED_SPEC_FRACTION = 0.5

export function isRunnablePlaywrightSpec(file: string): boolean {
  return file.startsWith('playwright/tests/') && file.endsWith('.spec.mts')
}

function validatedShardTotalOverride(override?: string): number | undefined {
  if (override === undefined || override === '') return undefined
  if (!/^[1-9]\d*$/.test(override)) {
    throw new Error(
      `Playwright shard-total override must be a positive integer, got: '${override}'`,
    )
  }
  const parsedOverride = Number(override)
  if (parsedOverride > GITHUB_MATRIX_MAX_JOBS) {
    throw new Error(
      `Playwright shard-total override must not exceed ${GITHUB_MATRIX_MAX_JOBS}, got: ${parsedOverride}`,
    )
  }
  return parsedOverride
}

export function playwrightShardTotal(specFileCount: number, override?: string): number {
  if (!Number.isInteger(specFileCount) || specFileCount < 0) {
    throw new Error(
      `runnable Playwright spec count must be a non-negative integer, got: ${specFileCount}`,
    )
  }

  const overrideTotal = validatedShardTotalOverride(override)
  if (overrideTotal !== undefined) return overrideTotal

  const shardTotal = Math.max(
    1,
    Math.ceil(
      (specFileCount * PLAYWRIGHT_ESTIMATED_SECONDS_PER_SPEC) / PLAYWRIGHT_EXECUTION_BUDGET_SECONDS,
    ),
  )
  if (shardTotal > GITHUB_MATRIX_MAX_JOBS) {
    throw new Error(
      `computed Playwright shard total must not exceed ${GITHUB_MATRIX_MAX_JOBS}, got: ${shardTotal}`,
    )
  }
  return shardTotal
}

export function shardMatrix(shardTotal: number): number[] {
  return Array.from({ length: shardTotal }, (_, index) => index + 1)
}

export function runnablePlaywrightSpecs(worktreeRoot: string): string[] {
  return globSync('playwright/tests/**/*', { cwd: worktreeRoot })
    .filter(isRunnablePlaywrightSpec)
    .toSorted()
}

export type PlaywrightShardPlan = {
  shardTotal: number
  /** Spec files per one-based shard, as a space-joined list; empty means use `--shard=i/n`. */
  shardFiles: Record<string, string>
}

/**
 * Shard count and file lists from recorded time (recorded total over per-shard budget), or the
 * count-based plan when the timings are missing, stale, or cover too few of the current specs.
 */
export function planPlaywrightShards(
  specs: readonly string[],
  timings: FileSeconds | undefined,
  override?: string,
): PlaywrightShardPlan {
  const timed =
    timings === undefined ? 0 : specs.filter(spec => Object.hasOwn(timings, spec)).length
  if (
    timings === undefined ||
    specs.length === 0 ||
    timed < specs.length * PLAYWRIGHT_MIN_TIMED_SPEC_FRACTION
  ) {
    return { shardTotal: playwrightShardTotal(specs.length, override), shardFiles: {} }
  }
  const totalSeconds = [...secondsPerFile(specs, timings).values()].reduce((a, b) => a + b, 0)
  const byTime = Math.max(
    1,
    Math.ceil(totalSeconds / (PLAYWRIGHT_WORKERS_PER_SHARD * PLAYWRIGHT_EXECUTION_BUDGET_SECONDS)),
  )
  // The override is validated by the count-based formula; a shard cannot be empty, so cap at files.
  const requested = validatedShardTotalOverride(override) ?? byTime
  if (requested > GITHUB_MATRIX_MAX_JOBS) {
    throw new Error(
      `computed Playwright shard total must not exceed ${GITHUB_MATRIX_MAX_JOBS}, got: ${requested}`,
    )
  }
  const shardTotal = Math.min(requested, specs.length)
  const shardFiles = Object.fromEntries(
    assignShards(specs, timings, shardTotal).map((files, index) => [
      String(index + 1),
      files.join(' '),
    ]),
  )
  return { shardTotal, shardFiles }
}

function readTimings(path: string | undefined): FileSeconds | undefined {
  if (!path || !existsSync(path)) return undefined
  return parseFreshTimings(readFileSync(path, 'utf8'), new Date())
}

if (import.meta.main) {
  const selected = decodeSelection(process.env['CI_TEST_SELECTION'])
  const { shardTotal, shardFiles: timedFiles } = planPlaywrightShards(
    selected ?? runnablePlaywrightSpecs(process.env['GITHUB_WORKSPACE'] ?? process.cwd()),
    readTimings(process.env['PLAYWRIGHT_TIMINGS_FILE']),
    process.env['SHARD_TOTAL_OVERRIDE'],
  )
  const total = selected === undefined ? shardTotal : Math.min(shardTotal, selected.length)
  const shardFiles =
    selected === undefined ||
    (Object.keys(timedFiles).length > 0 && Object.values(timedFiles).every(files => files !== ''))
      ? timedFiles
      : Object.fromEntries(
          assignShards(selected, Object.fromEntries(selected.map(file => [file, 1])), total).map(
            (files, index) => [String(index + 1), files.join(' ')],
          ),
        )
  const outputs = `shard-total=${total}\nshard-matrix=${JSON.stringify(shardMatrix(total))}\nshard-files=${JSON.stringify(shardFiles)}\n`
  if (Object.keys(shardFiles).length === 0) {
    console.log(
      '::warning::Playwright shard timings are missing, stale or too thin; falling back to --shard=i/n by test count',
    )
  }
  const output = process.env['GITHUB_OUTPUT']
  if (output) appendFileSync(output, outputs)
  console.log(outputs.trimEnd())
}
