import { describe, expect, it } from 'vitest'
import {
  FIXED_SHARD_SCENARIO_IDS,
  HN_SCALE_SHARD_SCENARIO_IDS,
  ORDINARY_EXPLAIN_SHARDS,
  PARTITION_SHARD_SCENARIO_IDS,
  SHARD_SCENARIO_IDS,
  assertFixedShardDeclarations,
  assertOrdinaryCompletedScenarios,
  assertShardCompletedScenarios,
  isOrdinaryExplainShard,
  parseExplainShard,
  type FixedExplainShard,
} from './explain-shards.mts'
import { EXPLAIN_SCENARIO_MANIFEST } from './scenario-manifest.mts'

const manifest = ['a', 'b', 'c', 'd', 'p1', 'p2']
const fixedShards: Readonly<Record<FixedExplainShard, readonly string[]>> = {
  partition: ['p1', 'p2'],
  'hn-scale': ['d'],
}

describe('parseExplainShard', () => {
  it('maps unset to every scenario and rejects unknown shards', () => {
    expect(parseExplainShard(undefined)).toBeUndefined()
    expect(parseExplainShard('')).toBeUndefined()
    expect(parseExplainShard('partition')).toBe('partition')
    expect(parseExplainShard('topics-retention')).toBe('topics-retention')
    expect(() => parseExplainShard('third')).toThrow('Invalid EXPLAIN_SHARD')
  })

  it('tells the ordinary shards from the fixture shards', () => {
    expect(ORDINARY_EXPLAIN_SHARDS.every(isOrdinaryExplainShard)).toBe(true)
    expect(isOrdinaryExplainShard('partition')).toBe(false)
    expect(isOrdinaryExplainShard('hn-scale')).toBe(false)
    expect(isOrdinaryExplainShard(undefined)).toBe(false)
  })
})

describe('assertFixedShardDeclarations', () => {
  it('passes for the real manifest and its fixture shards', () => {
    expect(() => assertFixedShardDeclarations(EXPLAIN_SCENARIO_MANIFEST)).not.toThrow()
    expect(FIXED_SHARD_SCENARIO_IDS.partition).toEqual(PARTITION_SHARD_SCENARIO_IDS)
    expect(FIXED_SHARD_SCENARIO_IDS['hn-scale']).toEqual(HN_SCALE_SHARD_SCENARIO_IDS)
    expect(PARTITION_SHARD_SCENARIO_IDS.length).toBeGreaterThan(0)
    expect(HN_SCALE_SHARD_SCENARIO_IDS.length).toBeGreaterThan(0)
  })

  it('rejects empty, unknown, duplicate, or overlapping fixture shard declarations', () => {
    expect(() => assertFixedShardDeclarations(manifest, fixedShards)).not.toThrow()
    expect(() => assertFixedShardDeclarations(manifest, { ...fixedShards, partition: [] })).toThrow(
      'partition shard declares unknown, empty, or duplicate ids',
    )
    expect(() =>
      assertFixedShardDeclarations(manifest, { ...fixedShards, partition: ['p1', 'gone'] }),
    ).toThrow('partition shard declares unknown, empty, or duplicate ids [gone]')
    expect(() =>
      assertFixedShardDeclarations(manifest, { ...fixedShards, partition: ['p1', 'p1'] }),
    ).toThrow('duplicate')
    expect(() =>
      assertFixedShardDeclarations(manifest, { partition: ['p1', 'd'], 'hn-scale': ['d'] }),
    ).toThrow('overlap on scenarios [d]')
  })
})

describe('assertShardCompletedScenarios', () => {
  it('requires the exact ordinary and fixed shard manifests', () => {
    for (const name of ['feeds-search', 'partition', 'hn-scale'] as const) {
      const expected = SHARD_SCENARIO_IDS[name]
      expect(() =>
        assertShardCompletedScenarios(expected, name, EXPLAIN_SCENARIO_MANIFEST),
      ).not.toThrow()
      expect(() =>
        assertShardCompletedScenarios(expected.slice(1), name, EXPLAIN_SCENARIO_MANIFEST),
      ).toThrow(`missing=[${expected[0]}]`)
    }
    expect(() => assertShardCompletedScenarios(manifest, undefined, manifest)).not.toThrow()
  })

  it('rejects empty, duplicate, unknown, or fixture scenarios inside an ordinary shard or domain', () => {
    expect(() =>
      assertOrdinaryCompletedScenarios([], manifest, 'feeds-follows', fixedShards),
    ).toThrow('completed no scenarios')
    expect(() =>
      assertOrdinaryCompletedScenarios(['a', 'a'], manifest, 'feeds-follows', fixedShards),
    ).toThrow('duplicates=[a]')
    expect(() =>
      assertOrdinaryCompletedScenarios(['a', 'p1'], manifest, 'recovery', fixedShards),
    ).toThrow('unexpected=[p1]')
    expect(() =>
      assertOrdinaryCompletedScenarios(['a', 'ghost'], manifest, 'copyright-cases', fixedShards),
    ).toThrow('unexpected=[ghost]')
  })
})
