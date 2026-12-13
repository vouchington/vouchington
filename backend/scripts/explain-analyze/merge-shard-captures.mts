import {
  type PlanCapture,
  mergePlanCaptures,
  writePlanCaptureFile,
} from '@vouchington/explain-plan'
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  EXPLAIN_SHARDS,
  SHARD_ARTIFACT_PREFIX,
  SHARD_SCENARIO_IDS,
  assertShardCompletedScenarios,
  readSelectedExplainShards,
  type ExplainShard,
} from './explain-shards.mts'
import { loadLatestPairedResults } from './paired-results.mts'
import { assertScenarioManifest } from './scenario-manifest-check.mts'
import { EXPLAIN_SCENARIO_MANIFEST } from './scenario-manifest.mts'

const V8_DIRECTORY = 'pruning-v8'

export interface ShardResults {
  shard: ExplainShard
  capture: PlanCapture
}

/**
 * Join the selected shards into the run analyze.mts gates. A full run must cover the manifest.
 */
export function mergeShardCaptures(
  shards: readonly ShardResults[],
  expectedShards: readonly ExplainShard[] = EXPLAIN_SHARDS,
): PlanCapture {
  const names = shards.map(shard => shard.shard).toSorted()
  if (JSON.stringify(names) !== JSON.stringify(expectedShards.toSorted()))
    throw new Error(
      `Expected one result set per shard (${expectedShards.join(', ')}); got ${names.join(', ')}`,
    )
  const ordered = expectedShards.map(name => shards.find(shard => shard.shard === name)!)
  for (const shard of ordered)
    assertShardCompletedScenarios(
      shard.capture.completed_scenario_ids,
      shard.shard,
      EXPLAIN_SCENARIO_MANIFEST,
    )
  const merged = mergePlanCaptures(ordered.map(shard => shard.capture))
  assertScenarioManifest(
    merged.completed_scenario_ids,
    expectedShards.flatMap(shard => SHARD_SCENARIO_IDS[shard]),
  )
  return merged
}

// Native V8 records from both shards feed one LCOV conversion; prefix the names so two runners
// that happened to pick the same process id and instant cannot overwrite each other. The
// converter reads only `coverage-*.json`, so the prefix goes after that stem.
function copyV8Coverage(shard: ExplainShard, shardDirectory: string, outputDir: string): void {
  const source = join(shardDirectory, V8_DIRECTORY)
  if (!existsSync(source)) return
  const target = join(outputDir, V8_DIRECTORY)
  mkdirSync(target, { recursive: true })
  for (const file of readdirSync(source))
    copyFileSync(join(source, file), join(target, file.replace(/^coverage-/, `coverage-${shard}-`)))
}

// The pruning proof runs in one shard; the merged output keeps its evidence beside the results.
function copyPruningProofs(shardDirectory: string, outputDir: string): void {
  for (const file of readdirSync(shardDirectory))
    if (file.startsWith('pruning-proof-') && file.endsWith('.json'))
      copyFileSync(join(shardDirectory, file), join(outputDir, file))
}

export async function mergeShardDirectories(
  shardsDirectory: string,
  outputDir: string,
  expectedShards: readonly ExplainShard[] = EXPLAIN_SHARDS,
): Promise<string> {
  const shards: ShardResults[] = []
  for (const shard of expectedShards) {
    const directory = join(shardsDirectory, `${SHARD_ARTIFACT_PREFIX}${shard}`)
    const { capture } = await loadLatestPairedResults(directory)
    mkdirSync(outputDir, { recursive: true })
    copyV8Coverage(shard, directory, outputDir)
    copyPruningProofs(directory, outputDir)
    shards.push({ shard, capture })
  }
  const merged = mergeShardCaptures(shards, expectedShards)
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
  mkdirSync(outputDir, { recursive: true })
  const resultsPath = join(outputDir, `capture-${timestamp}.json`)
  await writePlanCaptureFile(resultsPath, merged)
  return resultsPath
}

if (import.meta.main) {
  const shardsDirectory = process.argv[2]
  if (!shardsDirectory) throw new Error('Usage: merge-shard-captures.mts <shards-directory>')
  console.error(
    `Merged shard results into ${await mergeShardDirectories(shardsDirectory, join(import.meta.dirname, 'output'), readSelectedExplainShards())}`,
  )
}
