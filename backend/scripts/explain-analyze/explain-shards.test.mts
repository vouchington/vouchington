import { DOMAIN_SCENARIO_IDS } from './domain-scenario-ids.mts'
import { describe, expect, it } from 'vitest'
import {
  ORDINARY_SHARD_DOMAINS,
  composeShardScenarioIds,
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

describe('composeShardScenarioIds', () => {
  it('assigns every ordinary domain a nonempty manifest with exclusive ownership', () => {
    for (const shard of ORDINARY_EXPLAIN_SHARDS) {
      const required = SHARD_SCENARIO_IDS[shard]
      for (const domain of ORDINARY_SHARD_DOMAINS[shard]) {
        const ids = DOMAIN_SCENARIO_IDS[domain]
        expect(ids.length).toBeGreaterThan(0)
        expect(required).toEqual(expect.arrayContaining([...ids]))
      }
    }
    expect(new Set(EXPLAIN_SCENARIO_MANIFEST).size).toBe(EXPLAIN_SCENARIO_MANIFEST.length)
  })

  it('keeps RSS search and Hacker News captures with the domains that run them', () => {
    expect(DOMAIN_SCENARIO_IDS['feeds-follows']).toContain('rss-feed-search')
    expect(DOMAIN_SCENARIO_IDS['search-entities']).toContain('rss-feed-search-by-topic')
    expect(DOMAIN_SCENARIO_IDS['retention-recovery']).toContain('hacker-news-retention-page')
    expect(DOMAIN_SCENARIO_IDS['publication-topics']).toContain('hacker-news-posts-new-1m-low')
  })

  it('moves all captures with a reassigned domain and leaves the fixture shards intact', () => {
    const before = composeShardScenarioIds({
      ...ORDINARY_SHARD_DOMAINS,
      'feeds-search': ['feeds-follows', 'search-entities'],
      'posts-moderation': ['moderation'],
    })
    const after = composeShardScenarioIds({
      ...ORDINARY_SHARD_DOMAINS,
      'feeds-search': ['feeds-follows'],
      'posts-moderation': ['moderation', 'search-entities'],
    })

    const moved = DOMAIN_SCENARIO_IDS['search-entities']
    expect(before['feeds-search']).toEqual([...after['feeds-search'], ...moved])
    expect(after['posts-moderation']).toEqual([...before['posts-moderation'], ...moved])
    expect(after.partition).toEqual(PARTITION_SHARD_SCENARIO_IDS)
    expect(after['hn-scale']).toEqual(HN_SCALE_SHARD_SCENARIO_IDS)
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
    const [missing, ...rest] = SHARD_SCENARIO_IDS['feeds-search']
    expect(() =>
      assertShardCompletedScenarios([...rest, 'ghost'], 'feeds-search', EXPLAIN_SCENARIO_MANIFEST),
    ).toThrow(`missing=[${missing}] unexpected=[ghost]`)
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
