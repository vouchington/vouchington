import type { ExplainResult } from '@vouchington/explain-plan'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  EXPLAIN_SHARDS,
  HN_SCALE_SHARD_SCENARIO_IDS,
  ORDINARY_EXPLAIN_SHARDS,
  PARTITION_SHARD_SCENARIO_IDS,
  SHARD_ARTIFACT_PREFIX,
  type ExplainShard,
} from './explain-shards.mts'
import { mergeShardDirectories, mergeShardResults } from './merge-shard-results.mts'
import { EXPLAIN_SCENARIO_MANIFEST } from './scenario-manifest.mts'

const ordinaryIds = ORDINARY_EXPLAIN_SHARDS.map((_, index) => `scenario-${index}`)
const manifest = [...ordinaryIds, ...PARTITION_SHARD_SCENARIO_IDS, ...HN_SCALE_SHARD_SCENARIO_IDS]

function result(name: string): ExplainResult {
  return { name } as ExplainResult
}

function shard(name: ExplainShard, ids: readonly string[]) {
  return {
    shard: name,
    results: ids.map(result),
    repeatedResults: ids.map(id => result(`${id}:repeat`)),
    completedScenarioIds: ids,
  }
}

function validShards() {
  return [
    shard('partition', PARTITION_SHARD_SCENARIO_IDS),
    ...ORDINARY_EXPLAIN_SHARDS.map((name, index) => shard(name, [ordinaryIds[index]!])),
    shard('hn-scale', HN_SCALE_SHARD_SCENARIO_IDS),
  ]
}

describe('mergeShardResults', () => {
  it('concatenates complete shard results in registry order', () => {
    const merged = mergeShardResults(validShards(), manifest)
    expect(merged.completedScenarioIds).toEqual(manifest)
    expect(merged.results.map(item => item.name)).toEqual(manifest)
    expect(merged.repeatedResults.at(-1)?.name).toBe(`${HN_SCALE_SHARD_SCENARIO_IDS.at(-1)}:repeat`)
  })

  it('fails when shard outputs leave out a scenario or repeat one', () => {
    const shards = validShards()
    shards[1] = shard('feeds-search', [ordinaryIds[1]!])
    expect(() => mergeShardResults(shards, manifest)).toThrow('missing=[scenario-0]')
  })

  it('fails when a shard completes an unknown scenario', () => {
    const shards = validShards()
    shards[1] = shard('feeds-search', [ordinaryIds[0]!, 'ghost'])
    expect(() => mergeShardResults(shards, manifest)).toThrow('unexpected=[ghost]')
  })

  it('merges only the planned shards and rejects missing or unexpected results', () => {
    const expected = ['feeds-search', 'partition'] as const
    const feeds = shard('feeds-search', [ordinaryIds[0]!])
    const partition = shard('partition', PARTITION_SHARD_SCENARIO_IDS)
    expect(mergeShardResults([partition, feeds], manifest, expected).completedScenarioIds).toEqual([
      ordinaryIds[0],
      ...PARTITION_SHARD_SCENARIO_IDS,
    ])
    expect(() => mergeShardResults([feeds], manifest, expected)).toThrow('one result set per shard')
    expect(() => mergeShardResults(validShards(), manifest, expected)).toThrow(
      'one result set per shard',
    )
  })

  it('fails when a shard artifact is absent', () => {
    expect(() => mergeShardResults(validShards().slice(1), manifest)).toThrow(
      'one result set per shard',
    )
  })
})

describe('mergeShardDirectories', () => {
  it('writes one results and repeat pair plus prefixed native coverage', () => {
    const root = mkdtempSync(join(tmpdir(), 'explain-shards-'))
    try {
      const fixedIds = new Set([...PARTITION_SHARD_SCENARIO_IDS, ...HN_SCALE_SHARD_SCENARIO_IDS])
      const manifestOrdinaryIds = EXPLAIN_SCENARIO_MANIFEST.filter(id => !fixedIds.has(id))
      const byShard = new Map<ExplainShard, readonly string[]>([
        ['partition', PARTITION_SHARD_SCENARIO_IDS],
        ['hn-scale', HN_SCALE_SHARD_SCENARIO_IDS],
      ])
      // Give each shard a distinct portion of the real manifest.
      for (const [index, name] of ORDINARY_EXPLAIN_SHARDS.entries())
        byShard.set(
          name,
          manifestOrdinaryIds.filter(
            (_, offset) => offset % ORDINARY_EXPLAIN_SHARDS.length === index,
          ),
        )
      for (const name of EXPLAIN_SHARDS) {
        const ids = byShard.get(name)!
        const directory = join(root, 'shards', `${SHARD_ARTIFACT_PREFIX}${name}`)
        mkdirSync(join(directory, 'pruning-v8'), { recursive: true })
        writeFileSync(join(directory, 'pruning-v8', 'coverage-1.json'), name)
        if (name === 'partition') writeFileSync(join(directory, 'pruning-proof-1.json'), '{}')
        const payload = (suffix: string) =>
          JSON.stringify({
            results: ids.map(id => result(`${id}${suffix}`)),
            completedScenarioIds: ids,
          })
        writeFileSync(join(directory, 'results-2026-01-01T00-00-00-000Z.json'), payload(''))
        writeFileSync(join(directory, 'repeat-2026-01-01T00-00-00-000Z.json'), payload(':repeat'))
      }
      const output = join(root, 'output')
      const resultsPath = mergeShardDirectories(join(root, 'shards'), output)
      const merged = JSON.parse(readFileSync(resultsPath, 'utf8')) as {
        completedScenarioIds: string[]
      }
      expect(merged.completedScenarioIds.toSorted()).toEqual(EXPLAIN_SCENARIO_MANIFEST.toSorted())
      expect(readdirSync(join(output, 'pruning-v8')).toSorted()).toEqual(
        EXPLAIN_SHARDS.map(name => `coverage-${name}-1.json`).toSorted(),
      )
      expect(readdirSync(output).filter(file => file.startsWith('repeat-'))).toHaveLength(1)
      expect(readdirSync(output)).toContain('pruning-proof-1.json')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
