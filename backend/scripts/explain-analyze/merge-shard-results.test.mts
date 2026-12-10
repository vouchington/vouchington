import type { ExplainResult } from '@vouchington/explain-plan'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  EXPLAIN_SHARDS,
  SHARD_ARTIFACT_PREFIX,
  SHARD_SCENARIO_IDS,
  type ExplainShard,
} from './explain-shards.mts'
import { mergeShardDirectories, mergeShardResults } from './merge-shard-results.mts'
import { EXPLAIN_SCENARIO_MANIFEST } from './scenario-manifest.mts'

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
  return EXPLAIN_SHARDS.map(name => shard(name, SHARD_SCENARIO_IDS[name]))
}

describe('mergeShardResults', () => {
  it('concatenates complete shard results in registry order', () => {
    const merged = mergeShardResults(validShards().toReversed())
    expect(merged.completedScenarioIds).toEqual(EXPLAIN_SCENARIO_MANIFEST)
    expect(merged.results.map(item => item.name)).toEqual(EXPLAIN_SCENARIO_MANIFEST)
    expect(merged.repeatedResults.at(-1)?.name).toBe(`${EXPLAIN_SCENARIO_MANIFEST.at(-1)}:repeat`)
  })

  it('rejects an unknown or wrong-shard scenario even when all shard artifacts exist', () => {
    const name = 'feeds-search'
    const shards = validShards().slice(1)
    const ids = SHARD_SCENARIO_IDS[name]
    expect(() => mergeShardResults([shard(name, [...ids, 'ghost']), ...shards])).toThrow(
      'unexpected=[ghost]',
    )
    const wrong = SHARD_SCENARIO_IDS['posts-moderation'][0]!
    expect(() => mergeShardResults([shard(name, [...ids, wrong]), ...shards])).toThrow(
      `unexpected=[${wrong}]`,
    )
  })

  it('requires all planned shards and every expected scenario in a partial run', () => {
    const expected = ['feeds-search', 'partition'] as const
    const feeds = SHARD_SCENARIO_IDS['feeds-search']
    const partition = shard('partition', SHARD_SCENARIO_IDS.partition)
    expect(
      mergeShardResults([partition, shard('feeds-search', feeds)], expected).completedScenarioIds,
    ).toEqual([...feeds, ...SHARD_SCENARIO_IDS.partition])
    expect(() =>
      mergeShardResults([partition, shard('feeds-search', feeds.slice(1))], expected),
    ).toThrow(`missing=[${feeds[0]}]`)
    expect(() => mergeShardResults([partition], expected)).toThrow('one result set per shard')
    expect(() => mergeShardResults(validShards(), expected)).toThrow('one result set per shard')
  })

  it('fails when a shard artifact is absent', () => {
    expect(() => mergeShardResults(validShards().slice(1))).toThrow('one result set per shard')
  })
})

describe('mergeShardDirectories', () => {
  it('writes one results and repeat pair plus prefixed native coverage', () => {
    const root = mkdtempSync(join(tmpdir(), 'explain-shards-'))
    try {
      for (const name of EXPLAIN_SHARDS) {
        const ids = SHARD_SCENARIO_IDS[name]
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
