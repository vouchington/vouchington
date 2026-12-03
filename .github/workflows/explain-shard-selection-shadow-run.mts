import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync } from 'node:fs'
import type { ExplainShard } from '../../backend/scripts/explain-analyze/explain-shards.mts'
import {
  findMisses,
  listShardEntryFiles,
  selectShards,
  type JobConclusion,
  type Selection,
} from './explain-shard-selection-shadow.mts'

// Shadow mode only (#7295). `select` runs in the seed job and `report` after the shards. Neither
// can fail a job: an error becomes a warning, and the report says no selection was computed.

const summaryFile = process.env.GITHUB_STEP_SUMMARY ?? '/dev/null'

function renderSelectionSummary(selection: Selection, seconds: number): string {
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

function renderMissSummary(selection: Selection, misses: readonly ExplainShard[]): string {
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
  // Loaded here because the seed input graph needs the installed workspace; `report` runs without one.
  const { listExplainSeedInputs } = await import('./explain-analyze-seed-inputs.mts')
  const entries = listShardEntryFiles()
  const selection = selectShards({
    changedFiles: diff.split('\n').filter(Boolean),
    seedInputs: new Set(await listExplainSeedInputs()),
    entries,
    findReachedEntries: files => findReachedEntriesWithNoMistakes(files, entries),
    exists: existsSync,
  })
  const json = JSON.stringify(selection)
  console.log(`explain-shard-selection-shadow ${json}`)
  appendFileSync(
    summaryFile,
    renderSelectionSummary(selection, (performance.now() - startedAt) / 1000),
  )
  appendFileSync(process.env.GITHUB_OUTPUT ?? '/dev/null', `selection=${json}\n`)
}

function report(): void {
  const raw = process.env.SELECTION ?? ''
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
      '--method',
      'GET',
      `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}/jobs`,
      '-F',
      'per_page=100',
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

const command = process.argv[2]
try {
  if (command === 'select') await select()
  else if (command === 'report') report()
  else throw new Error(`Unknown command "${command}"; expected select|report`)
} catch (err) {
  console.log(`::warning title=EXPLAIN shard selection shadow::${String(err).slice(0, 300)}`)
}
