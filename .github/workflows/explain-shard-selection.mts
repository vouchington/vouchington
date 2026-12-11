import type { DependencyResult } from 'no-mistakes'
import {
  EXPLAIN_SHARDS,
  ORDINARY_SHARD_DOMAINS,
  type ExplainShard,
} from '../../backend/scripts/explain-analyze/explain-shards.mts'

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
  entries.set(`${EXPLAIN_DIR}publication-fixture-child.mts`, 'topics-retention')
  return entries
}

export type Selection = {
  mode: 'selected' | 'all'
  reason: string | null
  selected: ExplainShard[]
  skipped: ExplainShard[]
  changedFiles: number
}

type SelectionInput = {
  changedFiles: readonly string[]
  seedInputs: ReadonlySet<string>
  entries: ReadonlyMap<string, ExplainShard>
  readDependencyReport: (files: readonly string[]) => DependencyReport
  exists: (file: string) => boolean
}

export type DependencyReport = Pick<DependencyResult, 'files' | 'diagnostics'>

const SOURCE_FILE = /\.(?:m?ts|tsx|m?js|cjs|jsx)$/
const TEST_FILE = /\.test\.(?:m?ts|tsx|m?js)$/
const BUILD_INPUTS =
  /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.nvmrc|\.npmrc)$/

function everything(reason: string, changedFiles: number): Selection {
  return { mode: 'all', reason, selected: [...EXPLAIN_SHARDS], skipped: [], changedFiles }
}

/** Why a changed file forces every shard, or null when the import graph can place it. */
function runEverythingReason(file: string, seedInputs: ReadonlySet<string>): string | null {
  if (seedInputs.has(file)) return `seed input changed: ${file}`
  if (/^\.github\/(?:workflows|actions)\//.test(file) || file.startsWith('.github/ci-'))
    return `workflow or action changed: ${file}`
  if (file === 'ci/artifact-upload-outcome.mts') return `EXPLAIN gate input changed: ${file}`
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
  const total = input.changedFiles.length
  const selected = new Set<ExplainShard>()
  const graphFiles: string[] = []
  for (const file of input.changedFiles) {
    // Local article Markdown is loaded from disk by the seed, including when an article is removed.
    if (file.startsWith('articles/') && file.endsWith('.md'))
      return everything(`seed input changed: ${file}`, total)
    if (!input.seedInputs.has(file) && (TEST_FILE.test(file) || file.endsWith('.md'))) continue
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
    if (graphFiles.length > 0) {
      const report = input.readDependencyReport(graphFiles)
      const diagnostic = report.diagnostics[0]
      if (diagnostic !== undefined) {
        const { kind, config, file, detail } = diagnostic
        return everything(
          `dependency resolution incomplete (${kind}) at ${file ?? config ?? 'unknown path'}: ${detail}`,
          total,
        )
      }
      for (const { path } of report.files) {
        if (path === undefined) continue
        const shard = entries.get(path)
        if (shard !== undefined) selected.add(shard)
      }
    }
  } catch (err) {
    return everything(`impact analysis failed: ${String(err).slice(0, 300)}`, total)
  }
  const ordered = EXPLAIN_SHARDS.filter(shard => selected.has(shard))
  return {
    mode: 'selected',
    reason: null,
    selected: ordered,
    skipped: EXPLAIN_SHARDS.filter(shard => !selected.has(shard)),
    changedFiles: total,
  }
}
