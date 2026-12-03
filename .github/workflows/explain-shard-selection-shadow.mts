import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync } from 'node:fs'
import {
  EXPLAIN_SHARDS,
  ORDINARY_SHARD_DOMAINS,
  type ExplainShard,
} from '../../backend/scripts/explain-analyze/explain-shards.mts'

// Shadow mode only (#7295). Every shard still runs. This computes which shards a pull request's
// changed files reach through `no-mistakes dependents`, so the Actions run can report which shards
// selection would have skipped and whether any of them failed anyway. Nothing here changes a result.

const EXPLAIN_DIR = 'backend/scripts/explain-analyze/'

/** The files that run a shard's scenarios. A changed file that reaches one of them selects its shard. */
export function listShardEntryFiles(): ReadonlyMap<string, ExplainShard> {
  const entries = new Map<string, ExplainShard>()
  for (const [shard, domains] of Object.entries(ORDINARY_SHARD_DOMAINS))
    for (const domain of domains)
      entries.set(
        domain === 'capacity-audit'
          ? `${EXPLAIN_DIR}run-capacity-audit-scenarios.mts`
          : `${EXPLAIN_DIR}run-ordered-scenarios-${domain}.mts`,
        shard as ExplainShard,
      )
  entries.set(`${EXPLAIN_DIR}run-scenarios/comment-descendant-partitioned-pages.mts`, 'partition')
  entries.set(`${EXPLAIN_DIR}pruning/run.mts`, 'partition')
  entries.set(`${EXPLAIN_DIR}run-scenarios/hacker-news-scale.mts`, 'hn-scale')
  return entries
}

export type Selection = {
  mode: 'selected' | 'all'
  reason: string | null
  selected: ExplainShard[]
  wouldSkip: ExplainShard[]
  changedFiles: number
}

type SelectionInput = {
  changedFiles: readonly string[]
  seedInputs: ReadonlySet<string>
  entries: ReadonlyMap<string, ExplainShard>
  /** Returns the shard entry files that depend on the given files. */
  findReachedEntries: (files: readonly string[]) => readonly string[]
  exists: (file: string) => boolean
}

const SOURCE_FILE = /\.(?:m?ts|tsx|m?js|cjs|jsx)$/
const TEST_FILE = /\.test\.(?:m?ts|tsx|m?js)$/
const BUILD_INPUTS =
  /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.nvmrc|\.npmrc)$/

function everything(reason: string, changedFiles: number): Selection {
  return { mode: 'all', reason, selected: [...EXPLAIN_SHARDS], wouldSkip: [], changedFiles }
}

/** Why a changed file forces every shard, or null when the import graph can place it. */
function runEverythingReason(file: string, seedInputs: ReadonlySet<string>): string | null {
  if (seedInputs.has(file)) return `seed input changed: ${file}`
  if (/^\.github\/(?:workflows|actions)\//.test(file) || file.startsWith('.github/ci-'))
    return `workflow or action changed: ${file}`
  if (BUILD_INPUTS.test(file)) return `dependency or toolchain file changed: ${file}`
  if (/postgres/i.test(file)) return `PostgreSQL image or config path changed: ${file}`
  if (!SOURCE_FILE.test(file)) return `non-code input changed, which imports do not reach: ${file}`
  return null
}

/** Harness files are everything under the EXPLAIN folder except the scenarios and the pruning proof. */
function isHarnessFile(file: string, entries: ReadonlyMap<string, ExplainShard>): boolean {
  return (
    file.startsWith(EXPLAIN_DIR) &&
    !file.startsWith(`${EXPLAIN_DIR}run-scenarios/`) &&
    !file.startsWith(`${EXPLAIN_DIR}pruning/`) &&
    !entries.has(file)
  )
}

/** Fails open: anything it cannot place selects every shard and says why. */
export function selectShards(input: SelectionInput): Selection {
  const { entries } = input
  // Tests and Markdown are not run by any shard.
  const changed = input.changedFiles.filter(file => !TEST_FILE.test(file) && !file.endsWith('.md'))
  const total = input.changedFiles.length
  const selected = new Set<ExplainShard>()
  const graphFiles: string[] = []
  for (const file of changed) {
    const reason = runEverythingReason(file, input.seedInputs)
    if (reason !== null) return everything(reason, total)
    if (!input.exists(file)) return everything(`changed file no longer exists: ${file}`, total)
    if (isHarnessFile(file, entries))
      return everything(`EXPLAIN harness or plan gate changed: ${file}`, total)
    const own =
      entries.get(file) ?? (file.startsWith(`${EXPLAIN_DIR}pruning/`) ? 'partition' : null)
    if (own !== null) selected.add(own)
    graphFiles.push(file)
  }
  try {
    if (graphFiles.length > 0)
      for (const entry of input.findReachedEntries(graphFiles)) {
        const shard = entries.get(entry)
        if (shard !== undefined) selected.add(shard)
      }
  } catch (err) {
    return everything(`impact analysis failed: ${String(err).slice(0, 300)}`, total)
  }
  const ordered = EXPLAIN_SHARDS.filter(shard => selected.has(shard))
  return {
    mode: 'selected',
    reason: null,
    selected: ordered,
    wouldSkip: EXPLAIN_SHARDS.filter(shard => !selected.has(shard)),
    changedFiles: total,
  }
}

export type JobConclusion = { name: string; conclusion: string | null }

/** Would-skip shards whose job failed. Cancelled and skipped jobs are not misses. */
export function findMisses(
  wouldSkip: readonly ExplainShard[],
  jobs: readonly JobConclusion[],
): ExplainShard[] {
  return wouldSkip.filter(shard =>
    jobs.some(
      job =>
        job.name.endsWith(`explain-analyze (${shard})`) &&
        (job.conclusion === 'failure' || job.conclusion === 'timed_out'),
    ),
  )
}

export function renderSelectionSummary(selection: Selection, seconds: number): string {
  const lines = [
    '### EXPLAIN shard selection (shadow)',
    '',
    'Every shard still ran. This is what impact analysis would have selected.',
    '',
    `- Mode: ${selection.mode === 'all' ? 'all shards selected' : 'partial selection'}`,
    ...(selection.reason === null ? [] : [`- Reason: ${selection.reason}`]),
    `- Selected: ${selection.selected.join(', ') || 'none'}`,
    `- Would skip: ${selection.wouldSkip.join(', ') || 'none'}`,
    `- Changed files: ${selection.changedFiles}`,
    `- Selection took ${seconds.toFixed(1)}s`,
  ]
  return `${lines.join('\n')}\n`
}

export function renderMissSummary(selection: Selection, misses: readonly ExplainShard[]): string {
  const lines = [
    '### EXPLAIN shard selection misses (shadow)',
    '',
    `- Would skip: ${selection.wouldSkip.join(', ') || 'none'}`,
    `- Misses (would-skip shards that failed): ${misses.join(', ') || 'none'}`,
  ]
  return `${lines.join('\n')}\n`
}

function findReachedEntriesWithNoMistakes(
  files: readonly string[],
  entries: ReadonlyMap<string, ExplainShard>,
): string[] {
  const output = execFileSync(
    'pnpm',
    [
      'exec',
      'no-mistakes',
      '--timeout',
      '100',
      '--lock-timeout',
      '0',
      'dependents',
      ...files,
      '--format',
      'paths',
      ...[...entries.keys()].flatMap(entry => ['--filter', entry]),
    ],
    { encoding: 'utf8', timeout: 110_000, maxBuffer: 64 * 1024 * 1024 },
  )
  return output.split('\n').filter(line => entries.has(line))
}

async function select(): Promise<void> {
  const startedAt = performance.now()
  const diff = execFileSync('git', ['diff', '--name-only', '--no-renames', 'HEAD^1..HEAD'], {
    encoding: 'utf8',
  })
  // Loaded here because the seed input graph needs the installed workspace; the report command
  // runs without one.
  const { listExplainSeedInputs } = await import('./explain-analyze-seed-inputs.mts')
  const entries = listShardEntryFiles()
  const changedFiles = diff.split('\n').filter(Boolean)
  const selection = selectShards({
    changedFiles,
    seedInputs: new Set(await listExplainSeedInputs()),
    entries,
    findReachedEntries: files => findReachedEntriesWithNoMistakes(files, entries),
    exists: existsSync,
  })
  const seconds = (performance.now() - startedAt) / 1000
  const json = JSON.stringify(selection)
  console.log(`explain-shard-selection-shadow ${json}`)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY ?? '/dev/null',
    renderSelectionSummary(selection, seconds),
  )
  appendFileSync(process.env.GITHUB_OUTPUT ?? '/dev/null', `selection=${json}\n`)
}

function report(): void {
  const raw = process.env.SELECTION ?? ''
  const summaryFile = process.env.GITHUB_STEP_SUMMARY ?? '/dev/null'
  if (raw === '') {
    appendFileSync(
      summaryFile,
      '### EXPLAIN shard selection misses (shadow)\n\nNo selection was computed.\n',
    )
    return
  }
  const selection = JSON.parse(raw) as Selection
  const jobs = execFileSync(
    'gh',
    [
      'api',
      '--paginate',
      `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}/jobs?per_page=100`,
      '--jq',
      '.jobs[] | {name, conclusion}',
    ],
    { encoding: 'utf8', timeout: 60_000 },
  )
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line) as JobConclusion)
  const misses = findMisses(selection.wouldSkip, jobs)
  console.log(`explain-shard-selection-shadow-misses ${JSON.stringify(misses)}`)
  if (misses.length > 0)
    console.log(
      `::warning title=EXPLAIN shard selection miss::Would-skip shards failed: ${misses.join(', ')}`,
    )
  appendFileSync(summaryFile, renderMissSummary(selection, misses))
}

if (import.meta.main) {
  const command = process.argv[2]
  try {
    if (command === 'select') await select()
    else if (command === 'report') report()
    else throw new Error(`Unknown command "${command}"; expected select|report`)
  } catch (err) {
    // Shadow mode never fails a job; the summary says why there is no result.
    console.log(`::warning title=EXPLAIN shard selection shadow::${String(err).slice(0, 300)}`)
  }
}
