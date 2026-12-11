import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync } from 'node:fs'
import type { ExplainShard } from '../../backend/scripts/explain-analyze/explain-shards.mts'
import {
  listShardEntryFiles,
  selectShards,
  type DependencyReport,
  type Selection,
} from './explain-shard-selection.mts'

function renderSelectionSummary(selection: Selection, seconds: number): string {
  const lines = [
    '### EXPLAIN shard selection',
    '',
    `- Mode: ${selection.mode === 'all' ? 'all shards selected' : 'partial selection'}`,
    ...(selection.reason === null ? [] : [`- Reason: ${selection.reason}`]),
    `- Selected: ${selection.selected.join(', ') || 'none'}`,
    `- Skipped: ${selection.skipped.join(', ') || 'none'}`,
    `- Changed files: ${selection.changedFiles}`,
    `- Selection took ${seconds.toFixed(1)}s`,
  ]
  return `${lines.join('\n')}\n`
}

function readDependencyReport(
  files: readonly string[],
  entries: ReadonlyMap<string, ExplainShard>,
): DependencyReport {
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
      '--format',
      'json',
      ...[...entries.keys()].flatMap(entry => ['--filter', entry]),
      '--',
      ...files,
    ],
    { encoding: 'utf8', timeout: 110_000, maxBuffer: 64 * 1024 * 1024 },
  )
  const report = JSON.parse(output) as DependencyReport
  if (!Array.isArray(report.files) || !Array.isArray(report.diagnostics))
    throw new Error('no-mistakes returned an invalid dependency report')
  return report
}

export async function planExplainShards(changedFiles: readonly string[]): Promise<Selection> {
  const { listExplainSeedInputs } = await import('./explain-analyze-seed-inputs.mts')
  const entries = listShardEntryFiles()
  return selectShards({
    changedFiles,
    seedInputs: new Set(await listExplainSeedInputs()),
    entries,
    readDependencyReport: files => readDependencyReport(files, entries),
    exists: existsSync,
  })
}

function readDiffBase(): string {
  const base = process.env.EXPLAIN_DIFF_BASE
  if (base === 'HEAD^1') return base
  if (base === undefined || !/^[0-9a-f]{40}$/.test(base))
    throw new Error('Missing or invalid EXPLAIN diff base')

  // The two-commit checkout may only include the preceding queued entry.
  const local = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${base}^{commit}`], {
    stdio: 'ignore',
    timeout: 5_000,
  })
  if (local.status !== 0)
    execFileSync('git', ['fetch', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', base], {
      stdio: 'inherit',
      timeout: 30_000,
    })
  return base
}

if (import.meta.main) {
  const startedAt = performance.now()
  const base = readDiffBase()
  const diff = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', `${base}..HEAD`, '--'],
    {
      encoding: 'utf8',
      timeout: 15_000,
    },
  )
  const selection = await planExplainShards(diff.split('\0').filter(Boolean))
  const json = JSON.stringify(selection)
  console.log(`explain-shard-selection ${json}`)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY ?? '/dev/null',
    renderSelectionSummary(selection, (performance.now() - startedAt) / 1000),
  )
  appendFileSync(
    process.env.GITHUB_OUTPUT ?? '/dev/null',
    `shards=${JSON.stringify(selection.selected)}\n`,
  )
}
